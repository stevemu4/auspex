import { revisitStatus } from "../../../../companions/xhs-watch/src/revisit-budget";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Board, Note } from "../../../../lib/archive/xhs-board";
import {
  shDay,
  displayRange,
  interaction,
  freshness,
  signals,
} from "../../../../lib/archive/xhs-metrics";
const colors = ["#096aa8", "#b66d17", "#677c3d", "#9b5390"];
const names: Record<string, string> = {
  蜜雪冰城: "蜜雪",
  霸王茶姬: "霸王茶姬",
  奈雪的茶: "奈雪",
  沪上阿姨: "沪上阿姨",
  书亦烧仙草: "书亦",
  瑞幸咖啡: "瑞幸",
};
export function BrandMark({ name, avatars }: { name: string; avatars: Record<string, string> }) {
  const palette: Record<string, string> = {
    林里: "#9d7414",
    喜茶: "#4d677b",
    柠季: "#568059",
    霸王茶姬: "#934442",
    蜜雪冰城: "#ae3f4b",
    瑞幸咖啡: "#325da2",
  };
  const [unavailable, setUnavailable] = useState("");
  const hash = avatars[name];
  return (
    <span className="trend-mark" title={name}>
      {hash && hash !== unavailable ? (
        <img
          width="22"
          height="22"
          alt=""
          onError={() => setUnavailable(hash)}
          src={"/api/admin/xhs-avatar/" + hash}
        />
      ) : (
        <i aria-hidden="true" style={{ background: palette[name] ?? "#4e6a80", color: "#fff" }}>
          {name.slice(0, 1)}
        </i>
      )}
      {names[name] ?? name}
    </span>
  );
}
export function Trend({
  board,
  params,
  update,
  inspect,
  scores,
}: {
  board: Board;
  params: URLSearchParams;
  update: (args: Record<string, string>) => void;
  inspect: (n: Note) => void;
  scores: Map<string, number>;
}) {
  const choices = Array.from(
    new Set(["林里", ...board.brands, ...board.samples.map((x) => x.brand)]),
  );
  const requested = Array.from(
    new Set((params.get("brands") ?? "林里").split(",").filter((b) => choices.includes(b))),
  ).slice(0, 4);
  const brands = requested.length ? requested : ["林里"],
    count = Number(params.get("span")),
    days = count === 7 || count === 15 ? count : 30,
    absolute = params.get("scale") === "raw";
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(Date.parse(board.end) + (i - days + 1) * 86400000).toISOString().slice(0, 10),
  );
  const [cursor, setCursor] = useState(""),
    [warn, setWarn] = useState(""),
    [bucket, setBucket] = useState("");
  const selected = dates.includes(cursor) ? cursor : board.end,
    pos = dates.indexOf(selected);
  const readings = new Map<string, string>(),
    before = new Map<string, string>();
  for (const s of board.samples) {
    if (!brands.includes(s.brand)) continue;
    const d = shDay(s.at);
    readings.set(s.brand + d, s.raw);
    if (d < dates[0]) before.set(s.brand, s.raw);
  }
  const base = brands.map((b) => {
    const first = dates.map((d) => readings.get(b + d)).find((v) => v && displayRange(v)?.value);
    return first ? displayRange(first)!.value : null;
  });
  const notes = board.notes.filter(
    (n) =>
      brands.includes(n.brand) &&
      n.published &&
      dates.includes(shDay(n.published)) &&
      !["历史补录", "发布时间待核", "疑似新发 · 待核"].includes(freshness(n, board.end)),
  );
  const posts = new Map<string, Note[]>();
  for (const n of notes) {
    const k = n.brand + shDay(n.published!);
    posts.set(k, [...(posts.get(k) ?? []), n]);
  }
  const likes = new Map(board.likeDays.map((r) => [r.brand + r.date, r]));
  const comments = board.commentDays.filter(
    (r) => brands.includes(r.brand) && dates.includes(r.date),
  );
  const shots = board.snapshotDays.filter(
    (r) => brands.includes(r.brand) && dates.includes(shDay(r.at)),
  );
  const chartContainer = useRef<HTMLDivElement>(null);
  const [chartWidth, setChartWidth] = useState(800);
  useEffect(() => {
    const el = chartContainer.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setChartWidth(Math.max(280, Math.min(1100, entry.contentRect.width - 32))),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const W = chartWidth,
    L = 40,
    R = W - 20,
    H = 128,
    x = (i: number) => L + (i * (R - L)) / (days - 1),
    ix = (v: number) =>
      Math.max(0, Math.min(days - 1, Math.round(((v - L) * (days - 1)) / (R - L))));
  const fan = (b: string, i: number) => {
    const raw = readings.get(b + dates[i]);
    return raw ? displayRange(raw) : null;
  };
  const fanValues = brands.flatMap((b, j) =>
    dates.flatMap((_, i) => {
      const f = fan(b, i),
        den = absolute ? 1 : base[j];
      return f && den
        ? [(f.low * (absolute ? 1 : 100)) / den, (f.high * (absolute ? 1 : 100)) / den]
        : [];
    }),
  );
  const fanMin = Math.min(...fanValues),
    fanMax = Math.max(...fanValues),
    log = absolute && fanMin > 0 && fanMax / fanMin > 8;
  const fy = (v: number) => {
    const scale = (a: number) => (log ? Math.log(Math.max(1, a)) : a);
    const lo = scale(fanMin),
      hi = scale(fanMax);
    return hi === lo ? 60 : 100 - (80 * (scale(v) - lo)) / (hi - lo);
  };
  const like = (b: string, i: number) => {
    const s = likes.get(b + dates[i]),
      f = fan(b, i);
    return s && (absolute || f?.value) ? s.change * (absolute ? 1 : 10000 / f!.value) : null;
  };
  const likeVals = brands.flatMap((b) =>
      dates.flatMap((_, i) => {
        const v = like(b, i);
        return v === null ? [] : [v];
      }),
    ),
    lv = Math.max(1, ...likeVals.map(Math.abs));
  const observed = dates.filter((d) => brands.some((b) => readings.has(b + d))).length;
  const syncDays = brands.flatMap((b) => {
    const increases = dates.flatMap((d, i) => {
      const f = fan(b, i),
        p = i ? fan(b, i - 1) : null;
      return f && p && f.low > p.high ? [{ i, gain: f.value - p.value }] : [];
    });
    const peaks = dates.flatMap((d, i) => {
      const r = likes.get(b + d);
      return r && r.change > 0 ? [{ i, gain: r.change }] : [];
    });
    const largest = (a: { i: number; gain: number }[]) => a.sort((x, y) => y.gain - x.gain)[0];
    const a = largest(increases),
      c = largest(peaks);
    return a && c && Math.abs(a.i - c.i) <= 1
      ? [b + " · 粉丝增长 " + dates[a.i] + " / 点赞峰值 " + dates[c.i]]
      : [];
  });
  function frame(title: string, sub: string, content: ReactNode, height = H) {
    return (
      <section className="xb-panel trend-plot">
        <header>
          <h2>{title}</h2>
          <small>{sub}</small>
        </header>
        <svg
          viewBox={`0 0 ${W} ${height}`}
          role="group"
          aria-label={title + "，左右键切换日期"}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              setCursor(
                dates[Math.max(0, Math.min(days - 1, pos + (e.key === "ArrowLeft" ? -1 : 1)))],
              );
            }
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setCursor(dates[ix(((e.clientX - rect.left) * W) / rect.width)]);
          }}
        >
          {[0, 1, 2].map((j) => (
            <path
              key={j}
              d={`M${L} ${18 + (j * (height - 50)) / 2}H${R}`}
              stroke="#d7e2ea"
              strokeDasharray="3 5"
            />
          ))}
          {title === "粉丝走势" && Number.isFinite(fanMin) && (
            <g>
              <text x="0" y="23">
                {Intl.NumberFormat("zh-CN", {
                  notation: "compact",
                  maximumFractionDigits: 1,
                }).format(fanMax)}
              </text>
              <text x="0" y="100">
                {Intl.NumberFormat("zh-CN", {
                  notation: "compact",
                  maximumFractionDigits: 1,
                }).format(fanMin)}
              </text>
            </g>
          )}
          {title === "点赞日增" && likeVals.length > 0 && (
            <g>
              <text x="0" y="25">
                {Intl.NumberFormat("zh-CN", {
                  notation: "compact",
                  maximumFractionDigits: 1,
                }).format(lv)}
              </text>
              <text x="0" y="67">
                0
              </text>
            </g>
          )}
          {content}
          <path
            d={`M${x(pos)} 8V${height - 16}`}
            stroke="#326e98"
            opacity=".6"
            pointerEvents="none"
          />
          {[0, Math.floor((days - 1) / 2), days - 1].map((i) => (
            <text key={i} x={x(i)} y={height - 3} textAnchor="middle">
              {dates[i].slice(5)}
            </text>
          ))}
        </svg>
      </section>
    );
  }
  return (
    <div ref={chartContainer} className="trend-view">
      <section className="xb-panel trend-controls">
        <div className="trend-choices">
          {choices.map((b) => (
            <button
              key={b}
              aria-pressed={brands.includes(b)}
              onClick={() => {
                if (!brands.includes(b) && brands.length === 4) {
                  setWarn("最多同时比较 4 个品牌");
                  return;
                }
                if (brands.includes(b) && brands.length === 1) {
                  setWarn("至少保留一个品牌");
                  return;
                }
                setWarn("");
                update({
                  brands: (brands.includes(b)
                    ? brands.filter((k) => k !== b)
                    : [...brands, b]
                  ).join(","),
                });
              }}
            >
              <BrandMark name={b} avatars={board.avatars} />
            </button>
          ))}
        </div>
        {warn && <p role="status">{warn}</p>}
        <div className="trend-options">
          <div className="seg">
            {[7, 15, 30].map((v) => (
              <button aria-pressed={days === v} key={v} onClick={() => update({ span: String(v) })}>
                {v} 天
              </button>
            ))}
          </div>
          <div className="seg">
            {["index", "raw"].map((v) => (
              <button
                aria-pressed={absolute === (v === "raw")}
                key={v}
                onClick={() => update({ scale: v })}
              >
                {v === "raw" ? "原始读数" : "粉丝指数 / 每万粉点赞"}
              </button>
            ))}
          </div>
          <label>
            观测日期{" "}
            <select value={selected} onChange={(e) => setCursor(e.target.value)}>
              {dates.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <div className="trend-readings">
        {brands.map((b, j) => (
          <div key={b} style={{ borderTopColor: colors[j] }}>
            <BrandMark name={b} avatars={board.avatars} />
            <strong>
              {absolute
                ? (readings.get(b + selected) ?? "—")
                : base[j] && fan(b, pos)
                  ? ((100 * fan(b, pos)!.value) / base[j]!).toFixed(2)
                  : "—"}{" "}
              <small>{absolute ? "粉丝" : "粉丝指数"}</small>
            </strong>
            <small>
              {absolute ? "点赞日增" : "每万粉点赞日增"}{" "}
              {like(b, pos) === null
                ? "—"
                : (likes.get(b + selected)?.approx ? "约 " : "") +
                  like(b, pos)!.toFixed(absolute ? 0 : 2)}{" "}
              · 发帖 {posts.get(b + selected)?.length ?? 0} 篇
            </small>
            {before.has(b) && <small>窗口前读数 {before.get(b)}</small>}
          </div>
        ))}
      </div>
      {frame(
        "粉丝走势",
        `积累中 ${observed}/${days} 天 · ${absolute ? (log ? "绝对值 · 对数轴" : "绝对值") : "首个有效读数 = 100"} · 色带为显示精度估计范围`,
        brands.map((b, j) => {
          let prev: { i: number; v: number; lo: number; hi: number } | undefined;
          return dates.map((d, i) => {
            const f = fan(b, i),
              den = absolute ? 1 : base[j];
            if (!f || !den) return null;
            const k = (absolute ? 1 : 100) / den,
              v = fy(f.value * k),
              lo = fy(f.low * k),
              hi = fy(f.high * k),
              p = prev;
            prev = { i, v, lo, hi };
            return (
              <g key={b + d} fill={colors[j]}>
                {p && (
                  <>
                    <polygon
                      points={`${x(p.i)},${p.lo} ${x(i)},${lo} ${x(i)},${hi} ${x(p.i)},${p.hi}`}
                      opacity={i - p.i === 1 ? 0.13 : 0}
                    />
                    <line
                      x1={x(p.i)}
                      x2={x(i)}
                      y1={p.v}
                      y2={v}
                      stroke={colors[j]}
                      strokeWidth="2"
                      strokeDasharray={i - p.i > 1 ? "4 5" : undefined}
                    />
                  </>
                )}
                <line
                  x1={x(i)}
                  x2={x(i)}
                  y1={lo}
                  y2={hi}
                  stroke={colors[j]}
                  opacity=".28"
                  strokeWidth="6"
                />
                <circle cx={x(i)} cy={v} r="3">
                  <title>{b + " " + d + " " + readings.get(b + d)}</title>
                </circle>
                {posts
                  .get(b + d)
                  ?.some((n) => signals(n).some((s) => s === "联名合作" || s === "产品上新")) && (
                  <text x={x(i) - 3} y={Math.max(12, v - 8)}>
                    ⚑
                  </text>
                )}
              </g>
            );
          });
        }),
      )}
      {frame(
        "点赞日增",
        likeVals.length
          ? absolute
            ? "同帖相邻两天的最后一次读数之差"
            : "同帖日增 / 当日每万粉丝"
          : "积累中 · 同一篇笔记需要连续两天有主页读数",
        brands.map((b, j) =>
          dates.map((d, i) => {
            const v = like(b, i);
            if (v === null) return null;
            const y = 65 - (43 * v) / lv,
              p = i ? like(b, i - 1) : null;
            return (
              <g key={b + d}>
                {p !== null && (
                  <line x1={x(i - 1)} x2={x(i)} y1={65 - (43 * p) / lv} y2={y} stroke={colors[j]} />
                )}
                <circle cx={x(i)} cy={y} r="3" fill={colors[j]}>
                  <title>{b + " " + d + " · " + likes.get(b + d)?.paired + " 篇可比笔记"}</title>
                </circle>
              </g>
            );
          }),
        ),
      )}
      {syncDays.length > 0 && (
        <p className="xb-sub">
          同期观测 · {syncDays.join("，")}。两个指标出现的时间接近，无法归因。
        </p>
      )}
      {frame(
        "发帖与早期互动",
        "点气泡看原帖 · 绿圈为早期偏高 · 数字为同品牌当天篇数",
        brands.map((b, j) => (
          <g key={b}>
            <text x="0" y={25 + j * 31}>
              {b.slice(0, 3)}
            </text>
            {dates.map((d, i) => {
              const list = posts.get(b + d);
              if (!list) return null;
              const size = Math.min(
                  13,
                  5 + Math.log10(1 + Math.max(...list.map((n) => interaction(n) ?? 0))) * 2,
                ),
                isHigh = list.some((n) => (scores.get(n.id) ?? 0) >= 1.5);
              function open() {
                setCursor(d);
                if (list!.length === 1) inspect(list![0]);
                else setBucket(b + d);
              }
              return (
                <g
                  key={d}
                  role="button"
                  aria-label={b + " " + d + " " + list.length + " 篇"}
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      open();
                    }
                  }}
                >
                  <circle
                    cx={x(i)}
                    cy={22 + j * 31}
                    r={size}
                    fill={colors[j]}
                    stroke={isHigh ? "#268554" : "white"}
                    strokeWidth="2"
                  />
                  {list.length > 1 && (
                    <text x={x(i)} y={25 + j * 31} textAnchor="middle" style={{ fill: "white" }}>
                      {list.length}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        )),
        Math.max(88, brands.length * 31 + 29),
      )}
      {bucket && posts.has(bucket) && (
        <div className="group-notes">
          {posts.get(bucket)!.map((n) => (
            <button key={n.id} onClick={() => inspect(n)}>
              {n.brand}《{n.title}》 ↗
            </button>
          ))}
        </div>
      )}
      {frame(
        "评论区在聊什么",
        comments.length ? "按分类采集日统计首屏评论样本" : "暂无已归类的首屏评论",
        brands.map((b, j) =>
          dates.map((d, i) => {
            const total = comments
              .filter((c) => c.brand === b && c.date === d)
              .reduce((a, c) => a + c.n, 0);
            return total > 0 ? (
              <circle
                key={b + d}
                cx={x(i)}
                cy={22 + j * 19}
                r={Math.min(11, 3 + Math.sqrt(total))}
                fill={colors[j]}
              >
                <title>{b + " · " + total + " 条已分类"}</title>
              </circle>
            ) : null;
          }),
        ),
      )}
      {comments.length > 0 && (
        <section className="xb-panel feedback-mix">
          <h2>评论类别与情绪</h2>
          <small>
            {dates[0]} — {board.end} · 仅统计已归类的首屏样本
          </small>
          {brands.map((b) => {
            const rows = comments.filter((c) => c.brand === b),
              total = rows.reduce((a, c) => a + c.n, 0);
            if (!total) return null;
            const values = (key: "category" | "sentiment") =>
              Array.from(new Set(rows.map((r) => r[key])))
                .map((label) => ({
                  label,
                  n: rows.filter((r) => r[key] === label).reduce((a, c) => a + c.n, 0),
                }))
                .sort((a, b) => b.n - a.n);
            const cats = values("category"),
              sent = values("sentiment");
            const palette: Record<string, string> = {
              问门店: "#287aad",
              问价格: "#ad7528",
              夸口味: "#39866a",
              晒周边: "#9464a5",
              求返场: "#6479af",
              吐槽排队: "#c8796e",
              其他: "#8d9ba4",
              正: "#377955",
              中: "#69839c",
              负: "#b65c51",
            };
            const terms = new Map<string, number>();
            for (const t of board.termDays)
              if (t.brand === b && dates.includes(t.date))
                terms.set(t.term, (terms.get(t.term) ?? 0) + t.n);
            return (
              <article key={b}>
                <BrandMark name={b} avatars={board.avatars} />
                <strong>{total} 条</strong>
                {[cats, sent].map((list, i) => (
                  <div key={i}>
                    <div className="comment-stack">
                      {list.map((v) => (
                        <i
                          key={v.label}
                          title={v.label + " " + v.n + " 条"}
                          style={{ flex: v.n, background: palette[v.label] }}
                        />
                      ))}
                    </div>
                    <small>{list.map((v) => v.label + " " + v.n).join("　")}</small>
                  </div>
                ))}
                {terms.size > 0 && (
                  <small>
                    常见词　
                    {[...terms]
                      .sort((a, b) => b[1] - a[1])
                      .slice(0, 3)
                      .map(([v, n]) => v + " " + n)
                      .join("　")}
                  </small>
                )}
              </article>
            );
          })}
        </section>
      )}
      {board.pendingComments > 0 && (
        <small>全看板有 {board.pendingComments} 篇笔记的评论待归类。</small>
      )}
      <details className="xb-panel">
        <summary>重点笔记 24 / 72 小时回采 · {shots.length} 条</summary>
        <p>{revisitStatus(board.quota, board.opens)}</p>
        {board.windows && (
          <p>
            全看板近 7 天 · 窗内待采 {board.windows.due} 次 · 已过窗未记录 {board.windows.missed} 次
          </p>
        )}
        {!!board.quarantined && (
          <p role="alert">隔离待核 {board.quarantined} 条。请运维根据巡检报告核对内容并补投。</p>
        )}
        {!!board.sourcePending && (
          <p>全看板有 {board.sourcePending} 条待推笔记缺少作者凭据，已暂停补推，需人工核对。</p>
        )}
        {shots.length ? (
          shots.map((s) => (
            <p key={s.id + s.hour}>
              {s.brand} · {shDay(s.at)} · {s.hour} 小时 · 赞 {s.likes ?? "—"} / 藏{" "}
              {s.collects ?? "—"} / 评 {s.comments ?? "—"}
            </p>
          ))
        ) : (
          <p>所选范围暂无回采记录。</p>
        )}
      </details>
    </div>
  );
}

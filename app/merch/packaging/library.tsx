"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Columns2,
  ImageOff,
  Images,
  ScanSearch,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { brandColor } from "../../../lib/archive/brand-colors";
import {
  imagePath,
  ranked,
  parts,
  score,
  mergeRows,
  family,
  families,
  type Entry,
  type Photo,
  type Hit,
} from "../../../lib/packaging/library";
import s from "./library.module.css";

const examples = ["粉色樱花纸袋", "国风水墨杯套", "圣诞红绿配色", "极简黑白包装"];
const dims = ["主体清晰", "设计辨识", "构图配色", "资料依据"];
const caps = [30, 30, 20, 20];
const defaults = { brand: "", project: "", type: "", year: "", photo: "", sort: "" };
type Filters = typeof defaults;
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];
type Snapshot = { rows: Entry[]; ids: string[]; missing: number };
function Picture({ p, large = false }: { p?: Photo; large?: boolean }) {
  const [failed, setFailed] = useState("");
  const src = p ? imagePath(p, !large) : "";
  return p && failed !== src ? (
    <Image
      unoptimized
      width={368}
      height={240}
      src={src}
      alt={p.caption || "包材配图"}
      loading={large ? "eager" : "lazy"}
      onError={() => setFailed(src)}
    />
  ) : (
    <span className={s.emptyPic}>
      <ImageOff size={23} />
      {p ? "图片加载失败" : "暂无对应图片"}
    </span>
  );
}
function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? s.wide : s.dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className={s.paper}>
        <div className={s.dialogTitle}>
          <b>{title}</b>
          <button aria-label="关闭" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Report({ row, p }: { row: Entry; p: Photo | undefined }) {
  const detail = parts(row, p);
  if (!detail)
    return (
      <p className={s.hint}>
        {!p ? "尚无包材对照图。" : p.archive ? "只有项目配图。" : "当前图片尚未完成索引。"}{" "}
        暂不打分。
      </p>
    );
  return (
    <section className={s.report}>
      <h3>
        <Sparkles size={16} /> AI 参考分{" "}
        <strong>
          {score(row, p)}
          <small> / 100</small>
        </strong>
      </h3>
      {detail.map((n, i) => (
        <div className={s.bar} key={dims[i]}>
          <span>{dims[i]}</span>
          <i>
            <i style={{ width: (n / caps[i]) * 100 + "%" }} />
          </i>
          <b>
            {n} / {caps[i]}
          </b>
        </div>
      ))}
      <p>
        AI 推测风格 · {p?.rating?.style}　{p?.group ? "合照按整张画面评估。" : "按当前对照图评估。"}
      </p>
      <p>
        相对优势为
        {
          dims[
            detail
              .slice(0, 3)
              .map((v, i) => v / caps[i])
              .indexOf(Math.max(...detail.slice(0, 3).map((v, i) => v / caps[i])))
          ]
        }
        。{!row.urls.length ? "缺少来源链接。" : ""}
        {!row.details ? "缺少物料描述。" : ""}
        {p?.group ? "建议核对单件细节。" : ""}
      </p>
    </section>
  );
}
function Detail({
  row,
  close,
  similar,
  project,
  toggle,
  saved,
  full,
}: {
  row: Entry;
  close: () => void;
  similar: (p: Photo) => void;
  project: () => void;
  toggle: (item: Entry) => void;
  saved: boolean;
  full: boolean;
}) {
  const [pos, move] = useState(0);
  const p = row.photos[pos];
  return (
    <Modal title="包材详情" close={close} wide>
      <div className={s.detail}>
        <div className={s.gallery}>
          <div className={s.stage}>
            <Picture p={p} large />
            {row.photos.length > 1 && (
              <>
                <button
                  aria-label="上一张"
                  onClick={() => move((pos + row.photos.length - 1) % row.photos.length)}
                >
                  <ChevronLeft />
                </button>
                <button aria-label="下一张" onClick={() => move((pos + 1) % row.photos.length)}>
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <div className={s.caption}>
            {p && (
              <>
                <span>
                  {pos + 1} / {row.photos.length} ·{" "}
                  {p.archive ? "案卷配图" : p.group ? "多件合照" : "物品对照图"}
                </span>
                <a href={imagePath(p)} target="_blank" rel="noreferrer">
                  查看原图 <ArrowUpRight size={14} />
                </a>
              </>
            )}
          </div>
          {p && (
            <>
              <p>{p.caption}</p>
              <small>{p.credit}</small>
            </>
          )}
          <div className={s.actions}>
            {p?.rating && (
              <button className={s.primary} onClick={() => similar(p)}>
                <ScanSearch size={16} />
                找相似包材
              </button>
            )}
            <button
              disabled={!saved && full}
              onClick={() =>
                toggle(p ? { ...row, photos: [p, ...row.photos.filter((x) => x !== p)] } : row)
              }
            >
              <Bookmark size={15} />
              {saved ? "移出对比" : full ? "已选满 3 件" : "加入对比"}
            </button>
          </div>
        </div>
        <div className={s.read}>
          <div className={s.meta}>
            {row.brand}　/　{row.form}　/　{row.date || "日期待核"}
          </div>
          <h2>{row.name}</h2>
          <button className={s.projectLink} onClick={project}>
            {row.title} <ArrowUpRight size={14} />
          </button>
          <Report row={row} p={p} />
          <h3>项目记录</h3>
          <p>{row.details || "暂无补充描述"}</p>
          {row.access && <p>{row.access}</p>}
          <div className={s.links}>
            {row.linked && (
              <Link href={"/c/" + encodeURIComponent(row.project)}>
                查看案卷 <ArrowUpRight size={14} />
              </Link>
            )}
            {row.urls.map((url, i) => (
              <a href={url} key={url} target="_blank" rel="noreferrer">
                来源 {i + 1} <ArrowUpRight size={14} />
              </a>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
function diversified<T extends { row: Entry; grade: number }>(items: T[]) {
  const brands = new Set<string>(),
    projects = new Set<string>(),
    remaining: T[] = [],
    first: T[] = [],
    rest: T[] = [];
  for (const item of items) {
    const { brand, project } = item.row;
    if (projects.has(project) || item.grade < 0) rest.push(item);
    else if (brands.has(brand)) remaining.push(item);
    else {
      first.push(item);
      brands.add(brand);
    }
    projects.add(project);
  }
  return [...first, ...remaining, ...rest];
}
export default function Library({ initial, through }: { initial: Entry[]; through?: string }) {
  const [extra, setExtra] = useState<Snapshot | null>(null),
    [failed, setFailed] = useState(false),
    [reload, retry] = useState(0);
  const ai = initial.some((r) => r.photos.some((p) => p.rating));
  const [mode, setMode] = useState(ai);
  const [draft, setDraft] = useState(""),
    [query, setQuery] = useState(""),
    [hits, setHits] = useState<Hit[] | null>(null),
    [source, setSource] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [grouped, group] = useState(false);
  const [filters, setFilters] = useState(defaults),
    [limit, setLimit] = useState(24),
    [detail, show] = useState<Entry | null>(null),
    [compare, setCompare] = useState<Entry[]>([]),
    [dialog, setDialog] = useState(""),
    [expanded, expand] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/merch/packaging", { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v = await r.json();
        if (!c.signal.aborted) setExtra(v);
      })
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, [reload]);
  const rows = useMemo(
    () => mergeRows(initial, extra?.rows || [], new Set(extra?.ids)),
    [initial, extra],
  );
  const brands = useMemo(
    () => unique(rows.map((r) => r.brand)).sort((a, b) => a.localeCompare(b, "zh-CN")),
    [rows],
  );
  const years = unique(rows.map((r) => r.date.slice(0, 4)))
    .sort()
    .reverse();
  const projects = new Map(
    rows
      .filter((r) => !filters.brand || filters.brand === r.brand)
      .map((r) => [r.project, r.brand + " · " + r.title]),
  );
  function filter(k: keyof Filters, value: string) {
    setFilters((f) => ({ ...f, [k]: value, ...(k === "brand" ? { project: "" } : {}) }));
    setLimit(24);
  }
  function reset() {
    seq.current++;
    setBusy(false);
    setDraft("");
    setQuery("");
    setHits(null);
    setSource("");
    setNotice("");
    setLimit(24);
    setFilters(defaults);
  }
  async function search(value: string, photo?: Photo, useAI = mode) {
    const q = value.trim(),
      n = ++seq.current;
    setDraft(q);
    setNotice("");
    setSource("");
    setLimit(24);
    setFilters((f) => ({ ...f, sort: "" }));
    setHits(null);
    setQuery(q);
    if (!photo && (!q || !useAI)) {
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/merch/packaging/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(photo ? { photo: photo.id } : { query: q }),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (n === seq.current) {
        setHits(data.hits);
        setSource(photo?.id || "");
      }
    } catch {
      if (n === seq.current)
        setNotice(photo ? "相似图片检索暂不可用，请重试。" : "AI 暂不可用，已按关键词检索。");
    } finally {
      if (n === seq.current) setBusy(false);
    }
  }
  const all = useMemo(() => {
    const scoped = rows.filter(
      (r) =>
        (!filters.brand || r.brand === filters.brand) &&
        (!filters.project || r.project === filters.project) &&
        (!filters.year || r.date.startsWith(filters.year)) &&
        (!filters.photo ||
          (filters.photo === "rated"
            ? score(r) !== null
            : filters.photo === "yes"
              ? r.photos.length > 0
              : !r.photos.length)) &&
        (!source || !r.photos.some((p) => p.id === source)),
    );
    return ranked(scoped, source ? "#similar#" : query, hits, filters.sort);
  }, [rows, filters, query, hits, source]);
  const shown = all.filter((h) => !filters.type || family(h.row.form) === filters.type);
  const display = !filters.sort && !hits && !query ? diversified(shown) : shown;
  const sets = new Map<string, Entry[]>();
  for (const { row } of display) {
    const current = sets.get(row.project) ?? [];
    current.push(row);
    sets.set(row.project, current);
  }
  const count = grouped ? sets.size : display.length;
  const active = !!(query || source || Object.values(filters).some(Boolean));
  const selected = (r: Entry) => compare.some((c) => c.id === r.id);
  function toggle(r: Entry) {
    setCompare((old) =>
      old.some((c) => c.id === r.id) ? old.filter((c) => c.id !== r.id) : [...old, r].slice(0, 3),
    );
  }
  const select = (key: keyof Filters, label: string, entries: string[][]) => (
    <select aria-label={label} value={filters[key]} onChange={(e) => filter(key, e.target.value)}>
      <option value="">{label}</option>
      {entries.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </select>
  );
  return (
    <main className={s.root}>
      <div className={s.header}>
        <div>
          <Link href="/merch" className={s.back}>
            <ArrowLeft size={14} /> 周边策划室
          </Link>
          <h1>包材图鉴</h1>
          <div className={s.stats}>
            <b>{brands.length}</b> 品牌 <i /> <b>{new Set(rows.map((r) => r.project)).size}</b> 项目{" "}
            <i /> <b>{rows.length}</b> 件包材
          </div>
        </div>
        <div className={s.find}>
          <form
            className={s.search}
            onSubmit={(e) => {
              e.preventDefault();
              void search(draft);
            }}
          >
            <label className={s.mode}>
              {mode ? <Sparkles size={17} /> : <Search size={17} />}
              <select
                value={mode ? "ai" : "text"}
                aria-label="检索方式"
                onChange={(e) => {
                  const use = e.target.value === "ai";
                  setMode(use);
                  void search(draft, undefined, use);
                }}
              >
                {ai && <option value="ai">AI 找图</option>}
                <option value="text">关键词</option>
              </select>
            </label>
            <input
              type="search"
              autoComplete="off"
              aria-label="搜索包材"
              maxLength={160}
              placeholder={mode ? "描述颜色、风格、品牌或项目…" : "搜索品牌、项目或包材名称…"}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (!e.target.value) void search("");
              }}
            />
            <button className={s.primary} disabled={busy}>
              {busy ? "检索中" : "搜索"}
            </button>
          </form>
          <div className={s.examples}>
            <span>试试</span>
            {(mode ? examples : ["瑞幸", "杯套", "纸袋", "联名"]).map((v) => (
              <button
                key={v}
                onClick={() => {
                  reset();
                  void search(v);
                }}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>
      <nav className={s.types} aria-label="包材类别">
        {["", ...families].map((k) => (
          <button key={k} aria-pressed={filters.type === k} onClick={() => filter("type", k)}>
            {k || "全部"}
            <small>{k ? all.filter((h) => family(h.row.form) === k).length : all.length}</small>
          </button>
        ))}
      </nav>
      <div className={s.tools}>
        <button
          className={s.filterToggle}
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          <SlidersHorizontal size={15} /> 筛选
        </button>
        <div className={expanded ? s.filtersOpen : s.filters}>
          {select(
            "brand",
            "全部品牌",
            brands.map((b) => [b, b]),
          )}
          {select("project", "全部项目", [...projects])}
          {select(
            "year",
            "全部年份",
            years.map((y) => [y, y]),
          )}
          {select("photo", "图片状态", [
            ["yes", "有图"],
            ["rated", "已评分"],
            ["no", "暂无图"],
          ])}
        </div>
        <div className={s.sort}>
          <div className={s.grouping} role="group" aria-label="浏览方式">
            <button
              aria-pressed={!grouped}
              onClick={() => {
                group(false);
                setLimit(24);
              }}
            >
              单件
            </button>
            <button
              aria-pressed={grouped}
              onClick={() => {
                group(true);
                setLimit(24);
              }}
            >
              按项目
            </button>
          </div>
          {select("sort", hits ? "匹配优先" : "推荐排序", [
            ["score", "参考分从高到低"],
            ["date", "最新项目"],
          ])}
          <button className={s.help} onClick={() => setDialog("help")}>
            <CircleHelp size={15} /> 评分说明
          </button>
        </div>
      </div>
      <div className={s.status} aria-live="polite">
        <span>
          {busy
            ? "正在比对图片…"
            : source
              ? "相似包材"
              : hits
                ? "AI 匹配与关键词结果"
                : query
                  ? "关键词结果"
                  : filters.type || "全部包材"}
          　<b>{display.length}</b> 件 · {sets.size} 个项目 {query && <em>「{query}」</em>}
        </span>
        {active && (
          <button onClick={reset}>
            清空条件 <X size={14} />
          </button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {failed || extra?.missing ? (
        <p className={s.hint}>
          部分案卷未能同步，已保留可用记录。{" "}
          <button
            onClick={() => {
              setFailed(false);
              retry((i) => i + 1);
            }}
          >
            重试
          </button>
        </p>
      ) : null}
      {grouped ? (
        <section className={s.sets} aria-label="项目包材" aria-busy={busy}>
          {!busy &&
            [...sets].slice(0, limit).map(([id, entries]) => {
              const first = entries[0];
              return (
                <article key={id} className={s.set}>
                  <div>
                    <span className={s.brand}>
                      <i style={{ background: brandColor(first.brand) }} />
                      {first.brand}　{first.date.slice(0, 7)}
                    </span>
                    <h2>{first.title}</h2>
                    <button
                      onClick={() => {
                        reset();
                        filter("project", id);
                        group(false);
                        window.scrollTo(0, 0);
                      }}
                    >
                      看项目全套 <ArrowUpRight size={14} />
                    </button>
                  </div>
                  <div className={s.stack}>
                    {entries.map((item) => (
                      <button key={item.id} onClick={() => show(item)}>
                        <span className={s.sample}>
                          <Picture p={item.photos[0]} />
                        </span>
                        <span>
                          {item.form}
                          {score(item) !== null && (
                            <b>
                              <Sparkles size={12} />
                              {score(item)}
                            </b>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                </article>
              );
            })}
        </section>
      ) : (
        <section className={s.grid} aria-label="包材列表" aria-busy={busy}>
          {!busy &&
            display.slice(0, limit).map(({ row: r, grade, exact }) => (
              <article key={r.id} className={s.card}>
                <button
                  className={s.open}
                  onClick={() => show(r)}
                  aria-label={"查看 " + r.brand + " " + r.name}
                >
                  <div className={s.cover}>
                    <Picture p={r.photos[0]} />
                    <span className={s.badge}>{r.form}</span>
                    {r.photos.length > 1 && (
                      <span className={s.amount}>
                        <Images size={13} />
                        {r.photos.length}
                      </span>
                    )}
                  </div>
                  <div className={s.desc}>
                    <span className={s.brand}>
                      <i style={{ background: brandColor(r.brand) }} />
                      {r.brand}
                      <small>{r.date.slice(0, 7).replace("-", ".")}</small>
                    </span>
                    <strong title={r.name}>{r.name}</strong>
                    <p title={r.title}>{r.title}</p>
                    <div className={s.bottom}>
                      <span className={grade >= 0 ? s.grade : s.none}>
                        {grade >= 0 ? (
                          <>
                            <Sparkles size={14} /> {grade} <small>参考分</small>
                          </>
                        ) : r.photos.length ? (
                          r.photos[0]?.archive ? (
                            "项目配图"
                          ) : (
                            "待评分"
                          )
                        ) : (
                          "待补图"
                        )}
                      </span>
                      <small>
                        {hits
                          ? exact
                            ? "文字匹配"
                            : "视觉相似"
                          : r.photos[0]?.rating?.style || r.origin}
                      </small>
                    </div>
                  </div>
                </button>
                <button
                  className={s.pick}
                  aria-label={(selected(r) ? "移出" : "加入") + "对比 " + r.name}
                  aria-pressed={selected(r)}
                  disabled={!selected(r) && compare.length === 3}
                  title="加入对比"
                  onClick={() => toggle(r)}
                >
                  {selected(r) ? <Check size={17} /> : <Columns2 size={16} />}
                </button>
              </article>
            ))}
        </section>
      )}
      {!busy && !display.length && (
        <div className={s.empty}>
          <ScanSearch size={36} />
          <h2>{!extra && !failed ? "正在载入案卷" : "没有符合条件的包材"}</h2>
          {active && <button onClick={reset}>查看全部包材</button>}
        </div>
      )}
      {!busy && count > limit && (
        <button className={s.more} onClick={() => setLimit((n) => n + 24)}>
          加载更多 · 还有 {count - limit} {grouped ? "个项目" : "件"}
        </button>
      )}
      <footer>
        周边清单{through ? "截至 " + through : ""} ·{" "}
        {failed
          ? "案卷未同步"
          : !extra
            ? "案卷同步中"
            : extra.ids.length
              ? extra.ids.length + " 个可见案卷已核对"
              : "仅展示已收录清单"}{" "}
        · {rows.filter((r) => score(r) !== null).length} 件已评分
      </footer>
      {compare.length > 0 && (
        <div className={s.tray}>
          <span>已选 {compare.length} / 3</span>
          {compare.map((r) => (
            <button key={r.id} onClick={() => toggle(r)} aria-label={"取消 " + r.name}>
              <Picture p={r.photos[0]} />
              <X size={13} />
            </button>
          ))}
          <button
            className={s.primary}
            disabled={compare.length < 2}
            onClick={() => setDialog("compare")}
          >
            对比包材
          </button>
          <button aria-label="清空对比" onClick={() => setCompare([])}>
            <X size={16} />
          </button>
        </div>
      )}
      {detail && (
        <Detail
          row={detail}
          saved={selected(detail)}
          full={compare.length >= 3}
          toggle={toggle}
          close={() => show(null)}
          project={() => {
            reset();
            group(false);
            filter("project", detail.project);
            show(null);
            window.scrollTo(0, 0);
          }}
          similar={(p) => {
            show(null);
            reset();
            setMode(true);
            void search("", p);
            window.scrollTo(0, 0);
          }}
        />
      )}
      {dialog === "help" && (
        <Modal title="AI 参考分怎么算？" close={() => setDialog("")}>
          <section className={s.explain}>
            <p>用来挑选值得细看的设计图片。不能据此推断销量、成本或消费者喜好。</p>
            <h3>画面表现 · 80 分</h3>
            <p>
              中文 CLIP 模型对比正反描述，按图库内的相对位置折算。主体清晰占 30 分，设计辨识占 30
              分，构图配色占 20 分。风格是模型在预设标签中的推测。
            </p>
            <h3>资料依据 · 20 分</h3>
            <p>
              可追溯链接 10 分、包材描述 5 分、单件对照图 5
              分。合照评整幅画面。只有项目配图或缺少图片的记录保留在库中，不参与打分。
            </p>
            <p>
              默认展示该件包材中参考分最高的图片。AI
              搜索时优先展示最相似的图片，切换图片会更新参考分。指定颜色时，整张图的颜色占比也会影响排序，背景色可能干扰结果。
            </p>
            {!ai && <p>本环境未载入有效的图像索引，仅提供关键词检索。</p>}
          </section>
        </Modal>
      )}
      {dialog === "compare" && (
        <Modal wide title="包材对比" close={() => setDialog("")}>
          <div className={s.compare}>
            {compare.map((r) => (
              <article key={r.id}>
                <div className={s.sample}>
                  <Picture p={r.photos[0]} />
                </div>
                <h3>{r.name}</h3>
                <p>
                  {r.brand} · {r.form}
                </p>
                <p>{r.title}</p>
                <Report row={r} p={r.photos[0]} />
                <button
                  className={s.projectLink}
                  onClick={() => {
                    setDialog("");
                    show(r);
                  }}
                >
                  查看详情 <ArrowUpRight size={14} />
                </button>
              </article>
            ))}
          </div>
        </Modal>
      )}
    </main>
  );
}

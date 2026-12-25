"use client";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Search,
  Archive,
  Layers3,
  Columns2,
  Check,
  Plus,
  ListFilter,
  X,
  BookOpen,
  FolderOpen,
  CalendarDays,
  Paperclip,
} from "lucide-react";
import { useCabinetClientCache } from "./cabinet-directory";
import { CabinetCache } from "./cabinet-cache";
import { brandColor } from "../../lib/archive/brand-colors";
import { activityDate, activityTimeKey, sourceUrl } from "../../lib/archive/activity-view";
import type { Brand, CaseRecord, Evidence } from "../../lib/archive/domain";
import { WeekPanel } from "./week-panel";
import { ExecutiveRadarBanner } from "./executive-radar";
import s from "./research-desk.module.css";

const modes = ["desk", "list", "room"] as const;
type Mode = (typeof modes)[number];
function Proof({ record, open }: { record: CaseRecord; open: (e: Evidence) => void }) {
  const [pos, setPos] = useState(0);
  const e = record.evidence[pos];
  if (!e) return <p>尚未附上原始材料。</p>;
  const facts = record.facts.filter((f) => f.evidenceIds.includes(e.id));
  return (
    <div className={s.proof}>
      <ExecutiveRadarBanner />
      <div className={s.line}>
        <strong>
          <Paperclip size={15} /> 来源核对
        </strong>
        <div>
          {record.evidence.length > 1 && (
            <>
              <button aria-label="上一份证据" disabled={!pos} onClick={() => setPos(pos - 1)}>
                <ChevronLeft />
              </button>
              <small>
                {pos + 1} / {record.evidence.length}
              </small>
              <button
                aria-label="下一份证据"
                disabled={pos + 1 === record.evidence.length}
                onClick={() => setPos(pos + 1)}
              >
                <ChevronRight />
              </button>
            </>
          )}
        </div>
      </div>
      <button
        type="button"
        className={s.quote}
        onClick={() => open({ ...e, url: sourceUrl(e.url) })}
      >
        <span>{e.text || e.verbatim.join(" ") || e.caption || "查看原始附件"}</span>
        <small>
          {e.source || "原始材料"}　{e.observedAt}
          <ArrowUpRight size={14} />
        </small>
      </button>
      <div className={s.facts}>
        {facts.slice(0, 4).map((f) => (
          <span key={f.id}>
            {f.key} · {f.confirmedBy ? "已确认" : "待核"}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ResearchDesk({
  brands,
  counts,
  selected,
  select,
  saving,
  scope,
  open,
  renderRoom,
  pending,
  children,
}: {
  brands: Brand[];
  counts: Record<string, number>;
  selected: string[];
  select: (id: string) => void;
  saving: boolean;
  scope: string;
  open: (e: Evidence) => void;
  pending?: ReactNode;
  renderRoom?: () => ReactNode;
  children?: ReactNode;
}) {
  const shared = useCabinetClientCache();
  const [local] = useState(() => new CabinetCache(0));
  const cache = shared ?? local;
  const { brandRows, failedBrands, records, errors } = useSyncExternalStore(
    cache.subscribe,
    cache.snapshot,
    cache.snapshot,
  );
  const reader = useRef<HTMLElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("desk");
  const [picked, setPicked] = useState("");
  const [focus, setFocus] = useState("");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("date");
  const key = "auspex:desk:view:" + scope;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const value = localStorage.getItem(key);
        const choice = modes.find((v) => v === value);
        if (choice) setMode(choice);
        const prior = sessionStorage.getItem(key + ":brand");
        if (prior) setPicked(prior);
      } catch {
        /* Optional preferences. */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);
  function switchTo(value: Mode) {
    setMode(value);
    try {
      localStorage.setItem(key, value);
    } catch {}
  }
  const ordered = useMemo(
    () => [...brands].sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0)),
    [brands, counts],
  );
  const visible = useMemo(
    () =>
      ordered.filter((b) =>
        [b.name, b.category, ...(b.aliases || [])].some((label) =>
          label.toLowerCase().includes(query.trim().toLowerCase()),
        ),
      ),
    [ordered, query],
  );
  const brand = visible.find((b) => b.id === picked) || visible[0];
  const id = brand?.id;
  const list = useMemo(
    () =>
      [...(brandRows[id] || [])].sort((a, b) =>
        order === "count"
          ? b.evidenceCount - a.evidenceCount
          : activityTimeKey(b).localeCompare(activityTimeKey(a)),
      ),
    [brandRows, id, order],
  );
  const item = list.find((r) => r.id === focus) || list[0];
  const caseId = item?.id;
  const active = selected.includes(caseId);
  const path = "/c/" + encodeURIComponent(caseId);
  useEffect(() => {
    if (id && mode !== "room") void cache.brand(id, false);
  }, [cache, id, mode]);
  useEffect(() => {
    if (!caseId || mode === "room") return;
    const timer = setTimeout(() => void cache.record(caseId), 90);
    return () => clearTimeout(timer);
  }, [caseId, cache, mode]);
  useEffect(() => {
    const box = rail.current,
      el = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !el) return;
    const r = el.getBoundingClientRect(),
      b = box.getBoundingClientRect();
    if (mode === "list" && (r.top < b.top || r.bottom > b.bottom))
      box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
    if (r.left < b.left || r.right > b.right)
      box.scrollLeft += r.left - b.left - (b.width - r.width) / 2;
  }, [id, mode]);
  function pick(b: Brand) {
    setPicked(b.id);
    setFocus("");
    try {
      sessionStorage.setItem(key + ":brand", b.id);
    } catch {}
  }
  function step(sign: number) {
    const next = visible[visible.indexOf(brand) + sign];
    if (next) pick(next);
  }
  if (mode === "room")
    return (
      <>
        <button className={s.back} onClick={() => switchTo("desk")}>
          <Layers3 size={16} /> 返回研究台
        </button>
        {renderRoom ? renderRoom() : children}
      </>
    );
  return (
    <div className={s.scroll} data-desk>
      <div className={s.desk}>
        <WeekPanel>{pending}</WeekPanel>
        <div className={s.top}>
          <div>
            <small>BRAND RESEARCH</small>
            <h1>品牌研究台</h1>
          </div>
          <form action="/ask" className={s.find}>
            <Search size={19} />
            <input
              id="archive-search"
              name="q"
              maxLength={200}
              aria-label="检索全部案卷"
              placeholder="查品牌、活动、IP 或月份"
            />
            <kbd>/</kbd>
            <button aria-label="检索">
              <ArrowRight size={18} />
            </button>
          </form>
          <div className={s.switcher}>
            <button aria-pressed={mode === "desk"} onClick={() => switchTo("desk")}>
              <Layers3 />
              卷夹
            </button>
            <button aria-pressed={mode === "list"} onClick={() => switchTo("list")}>
              <ListFilter />
              索引
            </button>
            <button onClick={() => switchTo("room")}>
              <Archive />
              沉浸柜
            </button>
          </div>
        </div>
        <div className={s.line}>
          <div>
            <strong>品牌档案</strong>
            <small>
              {brands.length} 个品牌　/　{brands.reduce((a, b) => a + (counts[b.id] || 0), 0)}{" "}
              份案卷
            </small>
          </div>
          <div>
            <label className={s.filter}>
              <Search size={15} />
              <input
                placeholder="筛选品牌"
                aria-label="筛选品牌"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button aria-label="清空筛选" onClick={() => setQuery("")}>
                  <X />
                </button>
              )}
            </label>
            <button
              aria-label="上一个品牌"
              onClick={() => step(-1)}
              disabled={visible.indexOf(brand) <= 0}
            >
              <ChevronLeft />
            </button>
            <button
              aria-label="下一个品牌"
              onClick={() => step(1)}
              disabled={!brand || brand === visible.at(-1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <div ref={rail} className={mode === "desk" ? s.rail : s.index}>
          {visible.map((b) => (
            <button
              key={b.id}
              title={b.name}
              className={s.folder}
              style={{ "--tint": brandColor(b.name) } as CSSProperties}
              aria-pressed={id === b.id}
              onClick={() => pick(b)}
            >
              <span className={s.tab}>{b.category}</span>
              <span className={s.paper} />
              <span className={s.face}>
                <b>{b.name}</b>
                <span>{counts[b.id] || 0} 份案卷</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 100"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.25"
                >
                  {Array.from({ length: 10 }, (_, i) => (
                    <ellipse
                      key={i}
                      cx="68"
                      cy="54"
                      rx="43"
                      ry="16"
                      transform={`rotate(${i * 13} 61 60)`}
                    />
                  ))}
                </svg>
                {id === b.id && (
                  <i>
                    <Check size={14} />
                  </i>
                )}
              </span>
            </button>
          ))}
        </div>
        {!brand ? (
          <div className={s.empty}>
            没有匹配的品牌。<button onClick={() => setQuery("")}>清除条件</button>
          </div>
        ) : (
          <div className={s.workspace}>
            <section>
              <div className={s.line}>
                <h2>
                  <FolderOpen size={19} />
                  {brand.name}
                </h2>
                <select
                  aria-label="案卷排序"
                  value={order}
                  onChange={(e) => setOrder(e.target.value)}
                >
                  <option value="date">活动日期 ↓</option>
                  <option value="count">证据数量 ↓</option>
                </select>
              </div>
              {failedBrands[id] ? (
                <button onClick={() => cache.brand(id, false)}>案卷加载失败，点击重试</button>
              ) : !list.length ? (
                <p role="status">{brandRows[id] ? "该品牌还没有案卷。" : "正在读取案卷…"}</p>
              ) : (
                <div className={s.list} key={id}>
                  {list.map((row) => (
                    <button
                      key={row.id}
                      aria-pressed={row.id === caseId}
                      onClick={() => {
                        setFocus(row.id);
                        if (matchMedia("(max-width:760px)").matches)
                          requestAnimationFrame(() => {
                            reader.current?.focus({ preventScroll: true });
                            reader.current?.scrollIntoView({ block: "start" });
                          });
                      }}
                    >
                      <span className={s.stamp}>{row.type}</span>
                      <span>
                        <b>{row.title}</b>
                        <small>
                          {activityDate(row)}　·　{row.evidenceCount} 份证据
                        </small>
                      </span>
                      {selected.includes(row.id) ? (
                        <Check aria-label="已选入对比" size={16} />
                      ) : (
                        <ChevronRight size={16} />
                      )}
                    </button>
                  ))}
                </div>
              )}
              <div className={s.foot}>
                <Link prefetch={false} href={"/b/" + encodeURIComponent(id)}>
                  品牌详情 <ArrowUpRight size={15} />
                </Link>
                {saving ? (
                  <small role="status">正在保存…</small>
                ) : (
                  <Link prefetch={false} href="/compare">
                    <Columns2 size={15} /> 对比台 · {selected.length}/3 <ArrowRight size={15} />
                  </Link>
                )}
              </div>
            </section>
            {item && (
              <article ref={reader} key={caseId} tabIndex={-1}>
                <div className={s.line}>
                  <small>案卷速览　/　{item.type}</small>
                  <Link prefetch={false} href={path}>
                    查看详情 <ArrowUpRight size={15} />
                  </Link>
                </div>
                <h2>{item.title}</h2>
                <small>
                  <CalendarDays size={14} />
                  {activityDate(item)}　·　{item.dateBasis}
                </small>
                <div className={s.meta}>
                  <div>
                    <small>活动机制</small>
                    {item.mechanic || "待核"}
                  </div>
                  <div>
                    <small>参与门槛</small>
                    {item.threshold || "待核"}
                  </div>
                </div>
                {records[caseId] &&
                (records[caseId].version !== item.version || records[caseId].brandId !== id) ? (
                  <p role="alert">
                    案卷已变化，请
                    <button onClick={() => window.location.reload()}>刷新后核对</button>。
                  </p>
                ) : records[caseId] ? (
                  <Proof record={records[caseId]} open={open} />
                ) : errors[caseId] ? (
                  <button onClick={() => cache.record(caseId)}>材料读取失败，点击重试</button>
                ) : (
                  <p role="status">正在读取来源…</p>
                )}
                <div className={s.actions}>
                  <Link prefetch={false} href={path + "/research"}>
                    <BookOpen size={16} /> 研究材料
                  </Link>
                  <Link prefetch={false} href={path + "/workbench"}>
                    分析方案 <ArrowUpRight size={15} />
                  </Link>
                  {!active && selected.length >= 3 ? (
                    <Link href="/compare" prefetch={false}>
                      更换对比案卷
                    </Link>
                  ) : (
                    <button aria-pressed={active} onClick={() => select(caseId)}>
                      {active ? <Check size={15} /> : <Plus size={15} />}
                      {active ? "移出对比" : "加入对比"}
                    </button>
                  )}
                </div>
              </article>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import type { Brand, CaseRecord, CaseSummary } from "../../lib/archive/domain";
import { brandColor } from "../../lib/archive/brand-colors";
import { activityContent } from "../../lib/archive/activity-view";
import { exactDate, monthDays } from "../../lib/archive/calendar-view";
import {
  brandShort,
  campaignEvents,
  campaignInMonth,
  campaignSearch,
  campaignMonth,
  eventOnDay,
  eventInMonth,
  eventDate,
  eventStatus,
} from "../../lib/archive/campaign-view";
import { CalendarNodes } from "./calendar-nodes";
import { CampaignRhythm } from "./campaign-rhythm";
import { CalendarInsights } from "./calendar-insights";
import { MonthlyAudit } from "./monthly-audit";
import { MonthExportButton } from "./month-export-button";
import { EvidenceGallery } from "./evidence-gallery";
import { CampaignTimeline } from "./campaign-timeline";
import s from "./archive-calendar.module.css";
const paint = (name: string) => ({ "--brand-color": brandColor(name) }) as CSSProperties;
const validMonth = (v: string | null): v is string => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
function CampaignReader({
  item,
  href,
  day,
  onDate,
}: {
  item: CaseSummary;
  href: string;
  day: string;
  onDate: (date: string) => void;
}) {
  const [record, setRecord] = useState<CaseRecord | null>(null),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/archive/cases/${encodeURIComponent(item.id)}`, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setRecord)
      .catch((e) => {
        if (e.name !== "AbortError") setError(true);
      });
    return () => abort.abort();
  }, [item.id, attempt]);
  const c = record ? activityContent(record) : null;
  return (
    <article className={s.reader} style={paint(item.brandName)}>
      <header className={s.readerHero}>
        <div className={s.readerMeta}>
          <span>
            <i />
            {item.brandName}
          </span>
          <span>{item.campaign?.category || "待整理"}</span>
        </div>
        <h2>{item.title}</h2>
        <p>{item.campaign?.context}</p>
        <div className={s.readerSub}>
          <span>一场活动 · 多个阶段</span>
          <Link href={href}>完整案卷 ↗</Link>
        </div>
      </header>
      {record && c ? (
        <>
          {record.campaign?.reviewNote &&
            !record.campaign.reviewNote.startsWith("公开来源补录。") && (
              <p className={s.reviewNote}>
                <b>证据提醒</b>
                {record.campaign.reviewNote}
              </p>
            )}
          <CampaignTimeline collapseReports record={record} day={day} onDate={onDate} />
          <section className={s.playbook} aria-label="产品与购买机制">
            <header>
              <span>ACTIVITY DETAILS</span>
              <h3>产品与购买机制</h3>
            </header>
            <dl>
              <div>
                <dt>核心主题</dt>
                <dd>{c.theme.text || item.campaign?.context || "主题待补"}</dd>
              </div>
              <div>
                <dt>主推产品</dt>
                <dd>{c.product.text || "来源未明确具体 SKU，不从图片或标题猜测。"}</dd>
              </div>
              <div className={s.wide}>
                <dt>门槛与权益</dt>
                <dd>{c.mechanic.text || "尚未取得可核实的购买或参与规则。"}</dd>
              </div>
              <div className={s.wide}>
                <dt>地区与渠道</dt>
                <dd>{c.scope.text || c.channels.text || "适用门店、地区和渠道待核。"}</dd>
              </div>
            </dl>
          </section>
          <details className={s.materials} open>
            <summary>
              包材、周边与传播素材{" "}
              <span className={s.whenClosed}>
                展开{c.images.length ? ` · ${c.images.length} 张图` : String.fromCharCode(32)}
              </span>
              <span className={s.whenOpen}>收起</span>
            </summary>
            <dl>
              <div>
                <dt>杯材 / 包装</dt>
                <dd>{c.packaging.text || "尚未取得独立的包材说明。"}</dd>
              </div>
              <div>
                <dt>周边 / 物料</dt>
                <dd>
                  {c.merch.text || c.materialNote.text || "尚未取得明确的周边清单及领取条件。"}
                </dd>
              </div>
              {c.channels.text && (
                <div>
                  <dt>传播方式</dt>
                  <dd>{c.channels.text}</dd>
                </div>
              )}
            </dl>
            <EvidenceGallery caseId={record.id} images={c.images} />
          </details>
          <section className={s.sourceBox}>
            <div>
              <h3>来源与待补</h3>
              <span>整理 {item.campaign?.reviewedAt || "待记录"}</span>
            </div>
            <p>{item.campaign?.dateNote}</p>
            {c.unknown.text && <p>{c.unknown.text}</p>}
            {c.sources.map((e) => (
              <a href={e.url} key={e.id} target="_blank" rel="noopener noreferrer">
                {e.source.replace(/^[SO]\d{3}\s*[·：:]\s*/, "")} ↗
              </a>
            ))}
            {!c.sources.length && <p>仅有原始表格或图片线索，尚缺可追溯的公开正文。</p>}
          </section>
        </>
      ) : (
        <div className={s.loading} role="status">
          {error ? (
            <>
              资料暂时未能加载。
              <button
                onClick={() => {
                  setError(false);
                  setAttempt((n) => n + 1);
                }}
              >
                重试
              </button>
            </>
          ) : (
            <div className={s.readerSkeleton}>
              <span>正在读取完整活动…</span>
              <i />
              <i />
              <i />
            </div>
          )}
        </div>
      )}
    </article>
  );
}
export function ArchiveCalendar({
  privateRooms = false,
  cases,
  brands,
  imageTools = false,
  insights = false,
  preview = false,
}: {
  cases: CaseSummary[];
  brands: Brand[];
  imageTools?: boolean;
  privateRooms?: boolean;
  insights?: boolean;
  preview?: boolean;
}) {
  const params = useSearchParams(),
    today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const [month, setMonth] = useState(() =>
    validMonth(params.get("month"))
      ? params.get("month")!
      : cases
          .map(campaignMonth)
          .filter((m): m is string => !!m)
          .sort()
          .at(-1) || today.slice(0, 7),
  );
  const [brand, setBrand] = useState(params.get("brand") || ""),
    [query, setQuery] = useState(params.get("q") || ""),
    [category, setCategory] = useState(params.get("type") || "");
  const [day, setDay] = useState(() =>
      exactDate(params.get("day") || "") ? params.get("day")! : "",
    ),
    [choice, setChoice] = useState(params.get("case") || ""),
    [showReports, setShowReports] = useState(params.get("reports") === "1"),
    [undatedOnly, setUndatedOnly] = useState(params.get("undated") === "1"),
    [view, setView] = useState<"month" | "rhythm" | "list">(
      params.get("view") === "rhythm" ? "rhythm" : params.get("view") === "list" ? "list" : "month",
    ),
    [monthDir, setMonthDir] = useState<"next" | "prev" | "none">("none");
  const [more, setMore] = useState(false);
  const panel = useRef<HTMLDialogElement>(null),
    dayRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const filtered = cases.filter(
    (c) =>
      (!brand || c.brandId === brand) &&
      (!category || c.campaign?.category === category) &&
      campaignSearch(c, query),
  );
  const monthly = filtered.filter((c) => campaignInMonth(c, month, showReports)),
    undated = filtered.filter(
      (c) => !campaignEvents(c).some((e) => e.kind !== "报道" && (e.date || e.month)),
    );
  const nodes = filtered.flatMap((c) =>
    campaignEvents(c)
      .filter((e) => showReports || e.kind !== "报道")
      .map((e) => ({ case: c, event: e })),
  );
  const onDay = nodes.filter((n) => eventOnDay(n.event, day));
  const visible = (
    undatedOnly
      ? undated
      : day
        ? monthly.filter((c) => onDay.some((n) => n.case.id === c.id))
        : monthly
  ).sort((a, b) => {
    const first = (c: CaseSummary) =>
      campaignEvents(c)
        .filter((e) => (showReports || e.kind !== "报道") && eventInMonth(e, month))
        .map((e) => e.date || "9999")
        .sort()[0] || "9999";
    return first(a).localeCompare(first(b)) || a.title.localeCompare(b.title, "zh");
  });
  const availableMonths = [
    ...new Set(
      filtered.flatMap((c) =>
        campaignEvents(c)
          .flatMap((e) => [e.date?.slice(0, 7) || e.month, e.end?.slice(0, 7)])
          .filter((m): m is string => !!m),
      ),
    ),
  ].sort();
  const selected = filtered.find((c) => c.id === choice);
  useEffect(() => {
    const dialog = panel.current;
    if (selected && !dialog?.open) dialog?.showModal();
    else if (!selected && dialog?.open) dialog.close();
  }, [selected]);
  useEffect(() => {
    if (!selected) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [selected]);
  const dates = monthDays(month),
    last = dates.findLastIndex((d) => d.startsWith(month)),
    grid = dates.slice(0, Math.ceil((last + 1) / 7) * 7);
  const latest = cases
      .map((c) => c.campaign?.coverageThrough || "")
      .sort()
      .at(-1),
    partial = monthly.filter((c) =>
      campaignEvents(c).some(
        (e) => (showReports || e.kind !== "报道") && !e.date && e.month === month,
      ),
    );
  useEffect(() => {
    const p = new URLSearchParams({ month });
    if (day) p.set("day", day);
    if (brand) p.set("brand", brand);
    if (query) p.set("q", query);
    if (category) p.set("type", category);
    if (selected) p.set("case", selected.id);
    if (showReports) p.set("reports", "1");
    if (undatedOnly) p.set("undated", "1");
    if (view !== "month") p.set("view", view);
    window.history.replaceState(null, "", `/calendar?${p}`);
  }, [month, day, brand, query, category, selected, showReports, undatedOnly, view]);
  function changeMonth(m: string) {
    if (!validMonth(m)) return;
    setMonthDir(m > month ? "next" : m < month ? "prev" : "none");
    setMonth(m);
    setDay("");
    setChoice("");
    setUndatedOnly(false);
  }
  function move(n: number) {
    const d = new Date(`${month}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    changeMonth(d.toISOString().slice(0, 7));
  }
  // Every month jump (buttons, keyboard, reader dates) slides in the matching direction.
  function jumpToMonth(m: string) {
    if (m === month) return;
    setMonthDir(m > month ? "next" : "prev");
    setMonth(m);
  }
  function switchView(next: "month" | "rhythm" | "list") {
    if (next === view) return;
    setMonthDir("none");
    setView(next);
  }
  function selectDay(d: string) {
    jumpToMonth(d.slice(0, 7));
    setDay(d);
    setChoice("");
    setUndatedOnly(false);
  }
  function resetDay() {
    setDay("");
    setChoice("");
    setUndatedOnly(false);
  }
  function keyboard(e: KeyboardEvent, d: string) {
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    if (!(e.key in step)) return;
    e.preventDefault();
    const next = new Date(Date.parse(d) + step[e.key] * 86400000).toISOString().slice(0, 10);
    selectDay(next);
    requestAnimationFrame(() => dayRefs.current[next]?.focus());
  }
  const href = (c: CaseSummary) =>
    `/c/${encodeURIComponent(c.id)}?${new URLSearchParams({ from: "calendar", month, brand, q: query, day, type: category, case: c.id, reports: showReports ? "1" : "0", undated: undatedOnly ? "1" : "0", view })}`;
  return (
    <section className={s.page} data-more={more} data-view={view} aria-label="竞品营销日历">
      <div className={s.mobileTools}>
        <strong>竞品日历</strong>
        <span>
          {month} · {monthly.length} 场
        </span>
        <button
          aria-controls="calendar-options"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          {more ? "收起工具" : "筛选与导出"}
          {!more && (brand || query || category) ? " · 已筛选" : ""}
        </button>
      </div>
      <header className={s.header}>
        <div>
          <p className={s.eyebrow}>CAMPAIGN CALENDAR</p>
          <h1>竞品营销日历</h1>
          {privateRooms && <Link href="/uplift?view=rhythm">未来八周 · 竞品节奏 →</Link>}
          <div className={s.coverage}>
            <span>
              已收录 <b>{cases.length}</b> 场活动 <em> / </em>
              <b>{new Set(cases.map((c) => c.brandId)).size}</b> 个品牌
            </span>
            <details>
              <summary>
                收录说明 <span>⌄</span>
              </summary>
              <p>
                最新资料 {latest || "待记录"} · 整理{" "}
                {cases
                  .map((c) => c.campaign?.reviewedAt || "")
                  .sort()
                  .at(-1) || "待记录"}
                <br />
                各品牌覆盖不均；未收录不代表没有发生。
              </p>
            </details>
          </div>
        </div>
        <div>
          {imageTools && (
            <Link href="/images" className={s.back}>
              图片补全 ↗
            </Link>
          )}
          <Link href="/" className={s.back}>
            按品牌查看 ↗
          </Link>
        </div>
      </header>

      <div className={s.toolbar} id="calendar-options">
        <div className={s.brands} aria-label="品牌筛选">
          <button
            aria-pressed={!brand}
            onClick={() => {
              setBrand("");
              resetDay();
            }}
          >
            全部品牌
          </button>
          {brands
            .filter((b) => cases.some((c) => c.brandId === b.id))
            .map((b) => (
              <button
                key={b.id}
                style={paint(b.name)}
                aria-pressed={brand === b.id}
                onClick={() => {
                  setBrand(brand === b.id ? "" : b.id);
                  resetDay();
                }}
              >
                <i />
                {brandShort(b.name)}
              </button>
            ))}
        </div>
        <div className={s.searchRow}>
          <input
            aria-label="搜索活动"
            placeholder="搜索品牌、产品或活动"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              resetDay();
            }}
          />
          <select
            aria-label="活动类型"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              resetDay();
            }}
          >
            <option value="">全部类型</option>
            {[...new Set(cases.map((c) => c.campaign?.category || "待整理"))].sort().map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {(brand || query || category || day || undatedOnly) && (
            <button
              type="button"
              className={s.clear}
              onClick={() => {
                setQuery("");
                setBrand("");
                setCategory("");
                resetDay();
              }}
            >
              重置筛选
            </button>
          )}
        </div>
        {brand && (
          <div className={s.brandMonths}>
            <span>已收录 {filtered.length} 场活动</span>
            {availableMonths.map((m) => (
              <button key={m} aria-pressed={month === m} onClick={() => changeMonth(m)}>
                {m.replace("-", " / ")}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className={s.workspace}>
        <section className={s.calendar} aria-label="整月活动总览">
          <header className={s.monthHeader}>
            <div>
              <p>{brand ? brands.find((b) => b.id === brand)?.name : "全部品牌"} · 月度总览</p>
              <h2>
                {month.slice(0, 4)} 年 <span>{Number(month.slice(5))} 月</span>
              </h2>
            </div>
            <div className={s.monthNav}>
              <div className={s.viewSwitch} role="group" aria-label="视图">
                <button aria-pressed={view === "month"} onClick={() => switchView("month")}>
                  月历
                </button>
                <button aria-pressed={view === "rhythm"} onClick={() => switchView("rhythm")}>
                  品牌节奏
                </button>
                <button aria-pressed={view === "list"} onClick={() => switchView("list")}>
                  活动清单
                </button>
              </div>
              <button aria-label="上个月" onClick={() => move(-1)}>
                ‹
              </button>
              <div className={s.monthPicker}>
                <select
                  aria-label="选择年份"
                  value={month.slice(0, 4)}
                  onChange={(e) => changeMonth(e.target.value + month.slice(4))}
                >
                  {[
                    ...new Set([
                      ...availableMonths.map((value) => Number(value.slice(0, 4))),
                      ...Array.from({ length: 11 }, (_, i) => Number(month.slice(0, 4)) - 5 + i),
                    ]),
                  ]
                    .sort((a, b) => a - b)
                    .map((year) => (
                      <option key={year} value={year}>
                        {year}年
                      </option>
                    ))}
                </select>
                <select
                  aria-label="选择月份"
                  value={month.slice(5)}
                  onChange={(e) => changeMonth(month.slice(0, 5) + e.target.value)}
                >
                  {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map(
                    (value) => (
                      <option key={value} value={value}>
                        {Number(value)}月
                      </option>
                    ),
                  )}
                </select>
              </div>
              <button aria-label="下个月" onClick={() => move(1)}>
                ›
              </button>
              <button className={s.today} onClick={() => selectDay(today)}>
                今天
              </button>
              <div className={s.exportTool}>
                <MonthExportButton
                  compact
                  key={JSON.stringify([month, brand, query, category, showReports])}
                  cases={monthly}
                  scope={{
                    month,
                    brand,
                    query,
                    category,
                    showReports,
                    label: [
                      brand ? brands.find((b) => b.id === brand)?.name : "全部品牌",
                      category,
                      query && `搜索-${query}`,
                    ]
                      .filter(Boolean)
                      .join("-"),
                  }}
                />
              </div>
            </div>
          </header>
          <div className={s.monthSummary}>
            {view !== "month" && (
              <>
                <strong>已收录 {monthly.length} 场活动</strong>
                <span>{new Set(monthly.map((c) => c.brandId)).size} 个品牌</span>
              </>
            )}
            <details className={s.coverageDetails}>
              <summary>收录说明 ⓘ</summary>
              <div>
                {" "}
                <MonthlyAudit
                  cases={cases}
                  brands={brands}
                  brand={brand}
                  month={month}
                  count={monthly.length}
                  filtered={!!query || !!category}
                  onPick={(id) => {
                    setQuery("");
                    setCategory("");
                    setChoice(id);
                  }}
                  onSelect={(b, m) => {
                    setBrand(b);
                    setQuery("");
                    setCategory("");
                    changeMonth(m);
                  }}
                />
              </div>
            </details>
          </div>
          {view !== "list" && (
            <>
              <p className={s.scrollHint}>
                {view === "month" ? "点击日期查看当天节点与进行中的活动" : "左右滑动查看整月 →"}
              </p>
              <div key={`${view}-${month}`} className={s.calendarStage} data-dir={monthDir}>
                {view === "rhythm" ? (
                  <CampaignRhythm
                    cases={filtered}
                    month={month}
                    showReports={showReports}
                    today={today}
                    day={day}
                    selectedId={selected?.id}
                    onPick={setChoice}
                    onDay={selectDay}
                  />
                ) : (
                  <CalendarNodes
                    cases={filtered}
                    month={month}
                    grid={grid}
                    day={day || (today.startsWith(month) ? today : month + "-01")}
                    today={today}
                    showReports={showReports}
                    onDay={selectDay}
                    onPick={setChoice}
                    keyboard={keyboard}
                    dayRefs={dayRefs}
                  />
                )}
              </div>
            </>
          )}
          <div className={s.calendarFooter}>
            <div className={s.legend}>
              <span>
                <i />
                来源记载
              </span>
              <span>
                <i />
                仅预告
              </span>
              <span>
                <i />
                待复核
              </span>
              <span>
                <i />
                {view === "month" ? "甘特带表示持续时间" : "延续至上 / 下月"}
              </span>
            </div>
            <label className={s.reports}>
              <input
                type="checkbox"
                checked={showReports}
                onChange={(e) => {
                  setShowReports(e.target.checked);
                  setDay("");
                }}
              />
              同时显示媒体报道日期
            </label>
            {(day || undatedOnly) && (
              <button type="button" className={s.clear} onClick={resetDay}>
                查看整月
              </button>
            )}
          </div>
          {view !== "list" && partial.length > 0 && (
            <section className={s.monthOnly} aria-label="仅知月份的活动">
              <header>
                <h3>日期待核 · {partial.length} 场</h3>
                <p>已确认月份，具体日期待补。</p>
              </header>
              <div>
                {partial.map((c) => (
                  <button key={c.id} style={paint(c.brandName)} onClick={() => setChoice(c.id)}>
                    <b>{c.brandName}</b>
                    <span>{c.title}</span>
                    <small>
                      {campaignEvents(c)
                        .filter(
                          (e) => (showReports || e.kind !== "报道") && !e.date && e.month === month,
                        )
                        .map((e) => `${e.kind} · ${eventStatus[e.status]}`)
                        .join(" / ")}{" "}
                      ↗
                    </small>
                  </button>
                ))}
              </div>
            </section>
          )}
        </section>
        <details
          className={s.activityList}
          key={`${month}-${day}-${undatedOnly}-${view}`}
          open={view === "list" || undatedOnly}
          aria-label="活动列表"
        >
          <summary>
            <span>
              {undatedOnly
                ? "日期待核线索"
                : day
                  ? `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8))} 日`
                  : "本月活动索引"}{" "}
              <b>{visible.length}</b>
            </span>
            <small>按活动阅读</small>
            <i>＋</i>
          </summary>
          <header>
            <div>
              <h2>
                {undatedOnly
                  ? "日期待核线索"
                  : day
                    ? `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8))} 日的活动`
                    : "本月活动索引"}
              </h2>
              <p className={s.listNote}>产品、权益、包材与图片，汇总在每场活动中。</p>
            </div>
            <span>
              {visible.length} 场{day ? ` · ${onDay.length} 个阶段` : ""}
            </span>
            {(day || undatedOnly) && (
              <button className={s.clear} onClick={resetDay}>
                返回整月
              </button>
            )}
          </header>
          <div className={s.activityCards}>
            {visible.length ? (
              visible.map((c) => {
                const es = campaignEvents(c).filter(
                  (e) =>
                    (showReports || e.kind !== "报道") && (undatedOnly || eventInMonth(e, month)),
                );
                return (
                  <button
                    className={s.activityRow}
                    key={c.id}
                    style={paint(c.brandName)}
                    aria-pressed={selected?.id === c.id}
                    onClick={() => setChoice(c.id)}
                  >
                    <span className={s.rowMeta}>
                      <span>
                        <i />
                        {brandShort(c.brandName)}
                      </span>
                      <small>{c.campaign?.category || "待整理"}</small>
                    </span>
                    <strong>{c.title}</strong>
                    <span className={s.steps}>
                      {es.slice(0, 4).map((e) => (
                        <span key={e.id} data-status={e.status}>
                          {eventDate(e)} · {e.kind}
                          {e.status === "recorded" ? "" : ` · ${eventStatus[e.status]}`}
                        </span>
                      ))}
                      {es.length > 4 && <span>+{es.length - 4}</span>}
                    </span>
                    <span className={s.rowFoot}>
                      {campaignEvents(c).filter((e) => e.kind !== "报道").length} 个阶段 ·
                      阅读完整活动 <b>↗</b>
                    </span>
                  </button>
                );
              })
            ) : (
              <div className={s.empty}>
                <h3>{day ? "这一天暂无已收录阶段" : "当前条件下暂无已收录活动"}</h3>
                <p>未收录不代表没有发生。</p>
                <button
                  onClick={() => {
                    if (day) {
                      resetDay();
                    } else {
                      setBrand("");
                      setQuery("");
                      setCategory("");
                      resetDay();
                    }
                  }}
                >
                  {day ? "查看整月" : "重置筛选"}
                </button>
              </div>
            )}
          </div>
        </details>
        {undated.length > 0 && (
          <button
            className={s.pending}
            aria-pressed={undatedOnly}
            onClick={() => {
              setUndatedOnly(!undatedOnly);
              setDay("");
              setChoice("");
            }}
          >
            日期待核线索 <b>{undated.length}</b>
            <span>活动日期或对应批次待确认 →</span>
          </button>
        )}
      </div>
      <dialog
        className={s.panel}
        ref={panel}
        aria-label={selected ? `${selected.brandName}活动详情` : "活动详情"}
        onClose={(e) => {
          if (e.target === e.currentTarget) setChoice("");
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
              panel.current?.close();
          }
        }}
      >
        <div className={s.detailNav}>
          <button onClick={() => panel.current?.close()}>← 返回整月总览</button>
          <span>品牌活动详情</span>
          <button aria-label="关闭活动详情" onClick={() => panel.current?.close()}>
            关闭 ×
          </button>
        </div>
        {selected && (
          <CampaignReader
            key={selected.id}
            item={selected}
            href={href(selected)}
            day={day}
            onDate={(d) => {
              jumpToMonth(d.slice(0, 7));
              setDay(d);
              if (campaignEvents(selected).some((e) => e.date === d && e.kind === "报道"))
                setShowReports(true);
              setUndatedOnly(false);
              panel.current?.close();
              setChoice("");
            }}
          />
        )}
      </dialog>
      {insights && (
        <CalendarInsights month={month} brand={brand} brands={brands} preview={preview} />
      )}
    </section>
  );
}

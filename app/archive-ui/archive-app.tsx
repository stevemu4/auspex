"use client";
import { conflicts } from "../../lib/archive/corrections";
import { archiveSearchUrl, readSearch } from "../../lib/archive/search-state";
import { Review } from "./week-panel";
import { CaseTools, PendingWork } from "./case-tools";
import { PageLoading } from "./navigation-feedback";
import { ResearchDesk } from "./research-desk";
import { ActivityDetail } from "./activity-detail";
import { activityDate, activityTimeKey } from "../../lib/archive/activity-view";
import activityStyles from "./activity-detail.module.css";
import { ImportedMaterial } from "./imported-material";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSyncExternalStore, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Brand, CaseRecord, CaseSummary, Evidence } from "../../lib/archive/domain";
import { suggestions } from "../../lib/archive/candidates";
import { summary, caseTypes, caseHitRate, hitRate, recentMonths } from "../../lib/archive/domain";
import s from "./archive.module.css";
import { SiteHeader } from "./site-chrome";
import dynamic from "next/dynamic";
import { api } from "./archive-api";
const subscribeHost = () => () => {};
const CompareView = dynamic(() => import("./archive-comparison").then((m) => m.CompareView));
const ArchiveSearch = dynamic(() => import("./archive-search").then((m) => m.ArchiveSearch));
const IngestModal = dynamic(() => import("./ingest-modal").then((m) => m.IngestModal));
const ArchiveCalendar = dynamic(() => import("./archive-calendar").then((m) => m.ArchiveCalendar), {
  loading: () => <PageLoading label="竞品日历" />,
});
import { brandColor } from "../../lib/archive/brand-colors";
const ImmersiveArchive = dynamic(
  () => import("./immersive-archive").then((m) => m.ImmersiveArchive),
  { loading: () => <PageLoading label="档案柜" /> },
);
import { campaignInMonth } from "../../lib/archive/campaign-view";
const cn = (...names: string[]) =>
  names
    .map((n) => s[n])
    .filter(Boolean)
    .join(" ");
const typeColors = {
  联名: "var(--ui-accent)",
  新品: "var(--ui-success)",
  节点: "var(--ui-warning)",
  渠道: "var(--ui-danger)",
};
const stageNames = ["速记", "证据", "反推", "回验"];
function paint(brandName: string): CSSProperties {
  return { "--fc": brandColor(brandName), "--fd": brandColor(brandName) } as CSSProperties;
}

function download(name: string, text: string) {
  const a = document.createElement("a");
  const u = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
export type CompareOption = Pick<CaseSummary, "id" | "title" | "start" | "brandName">;
export type RelatedCase = { id: string; title: string; date: string };
export interface Index {
  options?: CompareOption[];
  related?: RelatedCase[];
  drafts?: { id: string; title: string; createdAt: string }[];
  cases: CaseSummary[];
  brands: Brand[];
  preferences: { compare: string[] };
  vision: boolean;
  model: boolean;
}
export function ArchiveApp(props: {
  viewer: {
    displayName: string;
    email?: string;
    isAdmin: boolean;
    privateRooms?: boolean;
    canEditArchive?: boolean;
  };
  preview?: boolean;
  initialIndex?: Index;
  caseCounts?: Record<string, number>;
  initialLoadError?: string;
  initialCase?: CaseRecord | null;
}) {
  const path = usePathname();
  return <ArchiveContent key={path} {...props} />;
}
function CompareToggleButton({
  id,
  active,
  disabled,
  onToggle,
}: {
  id: string;
  active: boolean;
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(id)}
      disabled={disabled}
      style={{
        border: "1px solid var(--ui-line)",
        background: active ? "var(--ui-accent)" : "#fff",
        color: active ? "#fff" : "var(--ui-ink)",
        borderRadius: 5,
        padding: "4px 10px",
        fontSize: 12,
        cursor: "pointer",
      }}
    >
      {active ? "✓ 已选入对比" : "+ 加入对比"}
    </button>
  );
}

function ArchiveContent({
  viewer,
  preview = false,
  initialIndex,
  caseCounts,
  initialCase,
  initialLoadError,
}: {
  viewer: {
    displayName: string;
    email?: string;
    isAdmin: boolean;
    privateRooms?: boolean;
    canEditArchive?: boolean;
  };
  preview?: boolean;
  initialIndex?: Index;
  caseCounts?: Record<string, number>;
  initialLoadError?: string;
  initialCase?: CaseRecord | null;
}) {
  const imagePreview = useSyncExternalStore(
    subscribeHost,
    () => ["127.0.0.1:3294", "localhost:3294"].includes(window.location.host),
    () => false,
  );
  const canEdit = !!viewer.canEditArchive;
  const searchParams = useSearchParams();
  const path = usePathname(),
    router = useRouter();
  const search = readSearch(searchParams);
  const [index, setIndex] = useState<Index>(
    initialIndex || {
      cases: [],
      brands: [],
      preferences: { compare: [] },
      vision: false,
      model: false,
    },
  );
  const [loading, setLoading] = useState(!initialIndex && !initialLoadError),
    [loadError, setLoadError] = useState(initialLoadError || ""),
    [loadAttempt, setLoadAttempt] = useState(0),
    [error, setError] = useState(""),
    [detail, setDetail] = useState<CaseRecord | null>(initialCase || null),
    [ingestOpen, setIngestOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [sort, setSort] = useState("date"),
    [type, setType] = useState<string>(path === "/ask" ? search.type : "全部"),
    [query, setQuery] = useState(path === "/ask" ? search.query : ""),
    [activeFacts, setActiveFacts] = useState<string[]>([]),
    [lightbox, setLightbox] = useState<Evidence | null>(null),
    [runIndex, setRunIndex] = useState(-1);
  const [resumeJobId, setResumeJobId] = useState<string | undefined>();
  const lightRef = useRef<HTMLDialogElement>(null);
  const [savingSelection, setSavingSelection] = useState(false);
  const selectionSave = useRef<{ desired: string[]; confirmed: string[] } | null>(null);
  const applySelection = (compare: string[]) =>
    setIndex((current) => ({ ...current, preferences: { ...current.preferences, compare } }));
  const refresh = useCallback(async () => {
    const data = await api<Index>("/api/archive/index");
    setIndex(
      selectionSave.current
        ? { ...data, preferences: { compare: selectionSave.current.desired } }
        : data,
    );
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (initialLoadError && loadAttempt === 0) return;
    Promise.all([
      initialIndex && loadAttempt === 0
        ? Promise.resolve(initialIndex)
        : api<Index>("/api/archive/index"),
      initialIndex && loadAttempt === 0
        ? Promise.resolve(initialCase || null)
        : path.startsWith("/c/")
          ? api<CaseRecord>("/api/archive/cases/" + path.split("/")[2])
          : Promise.resolve(null),
    ])
      .then(([data, c]) => {
        if (!cancelled) {
          setIndex(
            selectionSave.current
              ? { ...data, preferences: { compare: selectionSave.current.desired } }
              : data,
          );
          setLoadError("");
          if (canEdit && new URLSearchParams(window.location.search).get("ingest") === "1") {
            const job = new URLSearchParams(location.search).get("job");
            if (job && /^xhs-[a-zA-Z0-9_-]{1,95}$/.test(job)) setResumeJobId(job);
            setIngestOpen(true);
            window.history.replaceState(null, "", window.location.pathname);
          }
          setDetail(c);
          setError("");
          setRunIndex(-1);
        }
      })
      .catch((e) => {
        if (!cancelled) setLoadError(e.message || "资料暂时无法读取，请重试");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, canEdit, loadAttempt, initialIndex, initialCase, initialLoadError]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        canEdit &&
        e.key.toLowerCase() === "n" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest("input,textarea,select,[contenteditable=true],dialog,[role=dialog]")
        )
      ) {
        e.preventDefault();
        setIngestOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [canEdit]);
  useEffect(() => {
    if (lightbox) lightRef.current?.showModal();
    else lightRef.current?.close();
  }, [lightbox]);
  const select = async (id: string) => {
    const pending = selectionSave.current;
    const current = pending?.desired ?? index.preferences.compare;
    const values = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    if (values.length > 3) {
      setError("最多对比三份案卷");
      return;
    }
    setError("");
    applySelection(values);
    if (pending) {
      pending.desired = values;
      return;
    }
    const save = { desired: values, confirmed: current };
    selectionSave.current = save;
    setSavingSelection(true);
    try {
      while (save.desired !== save.confirmed) {
        const target = save.desired;
        try {
          const response = await api<{ selected?: CaseSummary[] }>("/api/archive/preferences", {
            compare: target,
            includeSelected: path === "/compare",
          });
          if (response.selected) {
            const selected = response.selected;
            setIndex((old) => (old.options ? { ...old, cases: selected } : old));
          }
          save.confirmed = target;
          window.dispatchEvent(new CustomEvent("auspex-compare-saved", { detail: target }));
        } catch {
          if (target !== save.desired) continue;
          applySelection(save.confirmed);
          setError("对比选择未保存，已恢复上次保存的选择。请重新勾选。");
          break;
        }
      }
    } finally {
      selectionSave.current = null;
      setSavingSelection(false);
    }
  };
  const [reverseFallback] = useState(() => new Map<string, string>());
  const [editor, setEditor] = useState<{
    id: string;
    action: "facts" | "verdict";
    text: string;
    verdict?: string;
    version: number;
  } | null>(null);

  const change = async (action: string, body: Record<string, unknown>) => {
    if (!detail || !canEdit) return;
    const retryKey = `auspex-reverse-attempt:${viewer.email || viewer.displayName}:${detail.id}`;
    let requestId = crypto.randomUUID();
    if (action === "reverse") {
      try {
        requestId = sessionStorage.getItem(retryKey) || reverseFallback.get(retryKey) || requestId;
        reverseFallback.set(retryKey, requestId);
        sessionStorage.setItem(retryKey, requestId);
      } catch {
        requestId = reverseFallback.get(retryKey) ?? requestId;
        reverseFallback.set(retryKey, requestId);
      }
    }
    setBusy(true);
    setError("");
    try {
      const saved = await api<CaseRecord>(`/api/archive/cases/${detail.id}/${action}`, {
        ...body,
        version: detail.version,
        requestId,
      });
      setDetail(saved);
      if (action === editor?.action) setEditor(null);
      setIndex((old) => ({
        ...old,
        cases: old.cases.map((row) => (row.id === saved.id ? summary(saved) : row)),
      }));
      if (action === "reverse") {
        try {
          reverseFallback.delete(retryKey);
          sessionStorage.removeItem(retryKey);
        } catch {}
      }
    } catch (e) {
      if (
        action === "reverse" &&
        ((e as Error & { code?: string }).code === "REVERSE_ATTEMPT_FAILED" ||
          ((e as Error & { code?: string }).code === "REVERSE_RESULT_UNKNOWN" &&
            window.confirm("费用与结果待核。结束本次重试？下次手动生成会使用新额度。")))
      ) {
        try {
          reverseFallback.delete(retryKey);
          sessionStorage.removeItem(retryKey);
        } catch {}
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  function editPanel(id: string, action: "facts" | "verdict", sources: string[]) {
    if (!editor || editor.action !== action || editor.id !== id || !detail || !canEdit) return null;
    const fact = action === "facts";
    return (
      <section className={s.inlineEditor}>
        {detail.evidence
          .filter((e) => sources.includes(e.id))
          .map((e) => (
            <details open key={e.id}>
              <summary>
                {e.source} · {e.observedAt}
              </summary>
              <p>{e.text || e.verbatim.join("\n") || "请打开原始材料核对"}</p>
              <button className={s.textbtn} onClick={() => setLightbox(e)}>
                打开材料
              </button>
            </details>
          ))}
        <label>
          {fact ? "编辑事实 · 保存后需重新确认" : "回验依据 · " + editor.verdict}
          <textarea
            rows={4}
            maxLength={2000}
            value={editor.text}
            onChange={(event) => setEditor({ ...editor, text: event.target.value })}
          />
        </label>
        {editor.version !== detail.version && (
          <p role="alert">案卷已更新，请复制草稿，重新核对后再编辑。</p>
        )}
        <div className={s.actions}>
          <button
            className={s.btn}
            disabled={busy || editor.version !== detail.version || (fact && !editor.text.trim())}
            onClick={() =>
              change(
                action,
                fact
                  ? { action: "edit", factId: id, value: editor.text }
                  : { inferenceId: id, verdict: editor.verdict, note: editor.text },
              )
            }
          >
            保存{fact ? "修改" : "回验"}
          </button>
          <button className={s.textbtn} disabled={busy} onClick={() => setEditor(null)}>
            取消
          </button>
        </div>
      </section>
    );
  }
  const brand = index.brands.find((b) => b.id === path.split("/")[2]);
  const monthKeys = recentMonths();
  const filtered = index.cases.filter((c) => type === "全部" || c.type === type);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const run = detail?.runs[runIndex < 0 ? detail.runs.length - 1 : runIndex];
  function cards(rows: CaseSummary[]) {
    return (
      <div className={s.cards}>
        {rows.map((c) => (
          <article
            key={c.id}
            className={s.card}
            style={
              {
                "--tilt": `${((Array.from(c.id).reduce((a, x) => a + x.charCodeAt(0), 0) % 7) - 3) * 0.22}deg`,
              } as CSSProperties
            }
          >
            <div className={s.cardTop}>
              <span className={s.badge}>{c.type}</span>
              <time className={s.num}>{c.start}</time>
            </div>
            <Link href={"/c/" + c.id}>
              <h3>{c.title}</h3>
              <p>{c.mechanic || "材料已入卷，等待补充机制与细节。"}</p>
            </Link>
            <div className={s.cardFooter}>
              <span>{c.evidenceCount} 份来源资料</span>
              <label>
                <input
                  type="checkbox"
                  checked={index.preferences.compare.includes(c.id)}
                  onChange={() => select(c.id)}
                />{" "}
                对比
              </label>
            </div>
          </article>
        ))}
      </div>
    );
  }
  function filters() {
    return (
      <div className={s.filters}>
        <select aria-label="类型筛选" value={type} onChange={(e) => setType(e.target.value)}>
          {["全部", ...caseTypes].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
    );
  }
  function cabinet() {
    const renderRoom = () => (
      <ImmersiveArchive
        preview={preview}
        canEdit={canEdit}
        brands={index.brands}
        cases={index.cases}
        caseCounts={caseCounts}
        onIngest={() => setIngestOpen(true)}
      />
    );
    const pending = canEdit ? (
      <PendingWork
        resume={(id) => {
          setResumeJobId(id);
          setIngestOpen(true);
        }}
      />
    ) : null;
    if (!caseCounts || !index.brands.length)
      return (
        <>
          {pending}
          {renderRoom()}
        </>
      );
    return (
      <>
        <ResearchDesk
          pending={pending}
          brands={index.brands}
          counts={caseCounts}
          selected={index.preferences.compare}
          select={select}
          saving={savingSelection}
          scope={viewer.email || viewer.displayName}
          open={setLightbox}
          renderRoom={renderRoom}
        />
      </>
    );
  }
  function brandPage() {
    if (!brand) return <div className={s.empty}>找不到这个品牌。</div>;
    const rows = index.cases
      .filter((c) => c.brandId === brand.id)
      .sort((a, b) =>
        sort === "stage"
          ? b.evidenceCount - a.evidenceCount
          : activityTimeKey(b).localeCompare(activityTimeKey(a)),
      );
    return (
      <>
        <div className={s.crumb}>
          <Link href="/">档案柜</Link> / <span>{brand.name}</span>
        </div>
        <div style={paint(brand.name)}>
          <div className={s.openTab}>
            {brand.name} <span className={s.num}> / {String(rows.length).padStart(2, "0")}</span>
          </div>
          <div className={s.openBody}>
            <div className={s.sheet}>
              <div className={s.stats}>
                <span>{brand.category || "类别待核"}</span>
                <span>
                  <b>{rows.length}</b> 份案卷
                </span>
                <span>
                  <b>{rows.filter((c) => c.type === "联名").length}</b> 次联名
                </span>
                <span>
                  <b>{rows.filter((c) => c.type === "新品").length}</b> 次上新
                </span>
                {brand.scaleNote && (
                  <span>
                    {brand.scaleNote}（截至 {brand.scaleAsOf || "日期未提供"}）
                  </span>
                )}
              </div>
              <div className={s.rhythmLegend} aria-label="活动类型图例">
                {caseTypes.map((type) => (
                  <span key={type}>
                    <i style={{ background: typeColors[type] }} />
                    {type}
                  </span>
                ))}
                <small>每点一场，最多6点 · 跨月按覆盖月份显示</small>
              </div>
              <div className={s.rhythm}>
                {monthKeys.map((m) => (
                  <div key={m}>
                    <div className={s.rhythmCell}>
                      {rows
                        .filter((c) => campaignInMonth(c, m))
                        .slice(0, 6)
                        .map((c) => (
                          <span
                            key={c.id}
                            className={s.rhythmDot}
                            role="img"
                            aria-label={`${c.type}：${c.title}`}
                            title={`${c.type}：${c.title}`}
                            style={{ background: typeColors[c.type] }}
                          />
                        ))}
                    </div>
                    <small>
                      {Number(m.slice(5))}
                      <span className={s.monthSuffix}>月</span>
                    </small>
                  </div>
                ))}
              </div>
              <div className={s.head}>
                <h2>品牌动作</h2>
                {viewer.privateRooms && (
                  <Link href={"/uplift?view=rhythm&brand=" + encodeURIComponent(brand.id)}>
                    查看冲击记录 →
                  </Link>
                )}
                <select
                  aria-label="案卷排序"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="date">按时间倒序</option>
                  <option value="stage">按资料数量</option>
                </select>
              </div>
              {cards(rows)}
            </div>
          </div>
        </div>
      </>
    );
  }
  function casePage() {
    if (!detail) return <div className={s.empty}>找不到这条品牌动作。</div>;
    const fromCalendar = searchParams.get("from") === "calendar";
    const query = new URLSearchParams();
    for (const key of [
      "month",
      "brand",
      "q",
      "day",
      "type",
      "case",
      "reports",
      "undated",
      "view",
    ]) {
      const value = searchParams.get(key);
      if (value) query.set(key, value);
    }
    const back = fromCalendar ? `/calendar?${query.toString()}` : "/";
    const related =
      index.related ??
      index.cases
        .filter((c) => c.brandId === detail.brandId)
        .sort((a, b) => activityTimeKey(b).localeCompare(activityTimeKey(a)))
        .map((c) => ({
          id: c.id,
          title: c.title,
          date: c.campaign ? `${c.campaign.events.length} 个阶段 · 日期见案卷` : activityDate(c),
        }));
    const inCompare = index.preferences.compare.includes(detail.id);
    return (
      <div className={activityStyles.page}>
        <div className={activityStyles.backbar}>
          {searchParams.get("from") !== "ask" && (
            <Link href={back}>← {fromCalendar ? "返回竞品日历" : "返回档案柜"}</Link>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <Link href={`/b/${encodeURIComponent(detail.brandId)}`} prefetch={false}>
              品牌动作 / {detail.brandName} ↗
            </Link>
            <CompareToggleButton
              id={detail.id}
              active={inCompare}
              disabled={savingSelection}
              onToggle={select}
            />
            {viewer.privateRooms && (
              <Link
                href={`/merch/packaging?project=${encodeURIComponent(detail.id)}`}
                prefetch={false}
                style={{ fontSize: 12 }}
              >
                查看关联包材 ↗
              </Link>
            )}
          </div>
        </div>
        {canEdit && <CaseTools key={detail.id + detail.version} record={detail} />}
        <div className={activityStyles.pageGrid}>
          <article className={activityStyles.sheet}>
            <ActivityDetail
              review={<Review c={detail} busy={busy} edit={canEdit} save={change} />}
              record={detail}
              onAnalyze={() => router.push(`/c/${detail.id}/workbench`)}
              onManage={canEdit ? () => router.push(`/c/${detail.id}/research`) : undefined}
            />
          </article>
          <aside className={activityStyles.related}>
            <span>按品牌查看</span>
            <h2>{detail.brandName}</h2>
            <p>{related.length} 条已收录动作</p>
            {related.map((c) => (
              <Link
                key={c.id}
                href={`/c/${c.id}${fromCalendar ? "?from=calendar&" + query.toString() : ""}`}
                aria-current={c.id === detail.id ? "page" : undefined}
              >
                <time>{c.date}</time>
                {c.title}
              </Link>
            ))}
          </aside>
        </div>
      </div>
    );
  }
  function researchPage() {
    if (!detail) return <div className={s.empty}>找不到这份案卷。</div>;
    return (
      <>
        <div className={s.crumb}>
          <Link href="/">档案柜</Link> /{" "}
          <Link href={"/b/" + detail.brandId}>{detail.brandName}</Link> /{" "}
          <Link href={`/c/${detail.id}`}>品牌动作</Link> / <span>研究材料</span>
        </div>
        {canEdit && <CaseTools key={detail.id + detail.version} record={detail} />}
        <div className={s.dossHead}>
          <div>
            <div className={s.eyebrow}>
              {detail.brandName} / {detail.type}
            </div>
            <h1>{detail.title}</h1>
            <div className={s.meta}>
              <span>
                {detail.start || "日期待核实"}
                {detail.end ? ` → ${detail.end}` : ""} · {detail.dateBasis}
              </span>
              <span>{detail.evidenceCount} 份证据</span>
              <span>{stageNames[detail.stage]}</span>
            </div>
          </div>
          {canEdit && (
            <button className={cn("btn", "ghost")} onClick={() => setIngestOpen(true)}>
              ＋ 追加材料
            </button>
          )}
        </div>
        <ImportedMaterial record={detail} />
        <section className={s.planPanel} aria-label="案卷方案">
          <div>
            <div className={s.eyebrow}>ANALYSIS & PLANS</div>
            <h2>从这份案卷，继续分析</h2>
            <p>
              带入已确认事实和来源，补证据、检索、生成完整方案；结果仅保存在你自己的方案历史中。
            </p>
          </div>
          <Link className={s.btn} href={`/c/${detail.id}/workbench`}>
            分析方案 →
          </Link>
          {!!detail.briefs?.length && (
            <div className={s.planList}>
              {[...detail.briefs].reverse().map((plan, i) => (
                <Link
                  key={plan.id}
                  href={`/c/${detail.id}/workbench?brief=${encodeURIComponent(plan.id)}`}
                >
                  <span>{String(detail.briefs!.length - i).padStart(2, "0")}</span>
                  <strong>{plan.title}</strong>
                  <time>{plan.createdAt.slice(0, 10)}</time>
                  <span>查看方案 →</span>
                </Link>
              ))}
            </div>
          )}
        </section>
        <nav className={s.jumps} aria-label="研究分栏">
          <a href="#observed">
            所见 <b>{detail.facts.length}</b> 条事实
          </a>
          <a href="#inferred">
            所推 <b>{run?.inferences.length || 0}</b> 条推断
          </a>
          <a href="#verified">
            所验 <b>{run?.inferences.filter((i) => i.verdict && !i.needsReview).length || 0}</b>{" "}
            条已回验
          </a>
        </nav>
        <div className={s.cols}>
          <section id="observed" className={s.col}>
            <h2>
              所见 <small>可追溯的事实</small>
            </h2>
            {canEdit && suggestions(detail).length > 0 && (
              <button
                className={cn("btn", "ghost", "small")}
                disabled={busy || !!editor}
                onClick={() => change("facts", { action: "suggest" })}
              >
                从原文补充待确认事实（{suggestions(detail).length}）
              </button>
            )}
            <div className={s.factControls}>
              <button
                disabled={!!editor}
                aria-pressed={unconfirmed}
                onClick={() => setUnconfirmed(!unconfirmed)}
              >
                {unconfirmed ? "显示全部事实" : "只看待核"} ·{" "}
                {detail.facts.filter((f) => !f.confirmedBy).length}
              </button>
            </div>
            {unconfirmed && detail.facts.every((f) => f.confirmedBy) && (
              <p role="status">暂无待核事实。</p>
            )}
            {detail.facts
              .filter((f) => !unconfirmed || !f.confirmedBy)
              .map((f) => (
                <article
                  id={"fact-" + f.id}
                  key={f.id}
                  className={s.fact}
                  data-lit={activeFacts.includes(f.id)}
                >
                  <div className={s.factHead}>
                    <span>{f.key}</span>
                    <span className={!f.confirmedBy ? s.pending : undefined}>
                      {f.confirmedBy ? "已确认" : "待确认"}
                    </span>
                  </div>
                  <p>{f.value}</p>
                  <div className={s.muted}>
                    {f.evidenceIds.map((id) => {
                      const e = detail.evidence.find((x) => x.id === id);
                      return e ? (
                        <button className={s.textbtn} key={id} onClick={() => setLightbox(e)}>
                          {e.source} · {e.observedAt}
                        </button>
                      ) : null;
                    })}
                  </div>
                  {editPanel(f.id, "facts", f.evidenceIds)}
                  {canEdit && (
                    <div className={s.factActions}>
                      {(!f.confirmedBy || conflicts(detail.facts, f)) && (
                        <button
                          disabled={busy || !!editor}
                          className={cn("btn", "ghost", "small")}
                          onClick={() => change("facts", { action: "confirm", factId: f.id })}
                        >
                          {conflicts(detail.facts, f) ? "选用此值，替换冲突项" : "确认事实"}
                        </button>
                      )}
                      <button
                        className={s.textbtn}
                        disabled={busy || !!editor}
                        onClick={() =>
                          setEditor({
                            action: "facts",
                            id: f.id,
                            text: f.value,
                            version: detail.version,
                          })
                        }
                      >
                        编辑
                      </button>
                      <button
                        className={s.textbtn}
                        disabled={busy || !!editor}
                        onClick={() => {
                          const affected = detail.runs
                            .flatMap((r) => r.inferences)
                            .filter((i) => i.factIds.includes(f.id));
                          if (
                            confirm(
                              `删除这条事实？${affected.length ? `将影响 ${affected.length} 条推断，相关依据会重新校验。` : "未被推断引用。"}`,
                            )
                          )
                            change("facts", { action: "delete", factId: f.id });
                        }}
                      >
                        删除
                      </button>
                    </div>
                  )}
                </article>
              ))}
            {!detail.facts.length && <p className={s.muted}>暂未整理出事实。</p>}
            <div className={s.actions}>
              {detail.evidence.map((e) => (
                <button
                  key={e.id}
                  className={cn("btn", "ghost", "small")}
                  onClick={() => setLightbox(e)}
                >
                  材料 {detail.evidence.indexOf(e) + 1} ·{" "}
                  {e.kind === "image" ? "图片" : e.kind === "link" ? "链接" : "文字"}
                </button>
              ))}
            </div>
          </section>
          <section id="inferred" className={s.col}>
            <h2>
              所推 <small>有依据，也有边界</small>
            </h2>
            {detail.runs.length > 1 && (
              <select
                disabled={!!editor}
                aria-label="反推版本"
                value={runIndex < 0 ? detail.runs.length - 1 : runIndex}
                onChange={(e) => setRunIndex(Number(e.target.value))}
              >
                {detail.runs.map((r, i) => (
                  <option value={i} key={r.id}>
                    第 {i + 1} 次 · {r.createdAt.slice(0, 10)}
                  </option>
                ))}
              </select>
            )}
            {run?.inferences.map((i) => (
              <article
                className={s.inf}
                key={i.id}
                tabIndex={0}
                onMouseEnter={() => setActiveFacts(i.factIds)}
                onMouseLeave={() => setActiveFacts([])}
                onFocus={() => setActiveFacts(i.factIds)}
                onBlur={() => setActiveFacts([])}
              >
                <div className={s.muted}>{i.question}</div>
                <p>{i.answer}</p>
                <span className={s.tier} data-tier={i.tier}>
                  {["", "● 推定", "◐ 推测", "○ 臆测"][i.tier]}
                </span>
                <span className={s.muted}> · {i.factIds.length} 条依据</span>
                {(!i.factIds.length ||
                  i.quoteChecks.some((q) => !i.factIds.includes(q.factId)) ||
                  !i.quoteChecks.length ||
                  i.quoteChecks.some((q) => !q.matched) ||
                  i.factIds.some((id) => !detail.facts.some((f) => f.id === id))) && (
                  <div className={s.bad}>依据未能匹配原文</div>
                )}
                {canEdit ? (
                  <div className={s.verdict}>
                    {["证实", "证伪", "无从得知"].map((v) => (
                      <button
                        disabled={
                          busy || (!!editor && (editor.id !== i.id || editor.action !== "verdict"))
                        }
                        key={v}
                        aria-pressed={i.verdict === v}
                        onClick={() =>
                          setEditor({
                            action: "verdict",
                            id: i.id,
                            verdict: v,
                            text:
                              editor?.action === "verdict" && editor.id === i.id
                                ? editor.text
                                : i.verdictNote || "",
                            version: detail.version,
                          })
                        }
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className={s.muted}>回验：{i.verdict || "待回验"}</p>
                )}
                {editPanel(
                  i.id,
                  "verdict",
                  run.input.filter((f) => i.factIds.includes(f.id)).flatMap((f) => f.evidenceIds),
                )}
                {run.input
                  .filter((f) => i.factIds.includes(f.id))
                  .map((f) => (
                    <details key={f.id}>
                      <summary>生成时依据 · {f.key}</summary>
                      <p>{f.value}</p>
                      {f.evidenceIds.map((id) => {
                        const e = detail.evidence.find((e) => e.id === id);
                        return e ? (
                          <button
                            key={id}
                            type="button"
                            className={s.textbtn}
                            onClick={() => setLightbox(e)}
                          >
                            查看材料 · {e.source} {e.observedAt}
                          </button>
                        ) : (
                          <span key={id}>历史材料暂不可用</span>
                        );
                      })}
                    </details>
                  ))}
                {i.needsReview && <p role="status">引用事实已变更，需复核。原回验为{i.verdict}</p>}
                {i.quoteChecks.map((q, n) => (
                  <p key={n} className={s.muted}>
                    {q.origin === "material"
                      ? "原始材料"
                      : q.origin === "fact"
                        ? "确认事实"
                        : q.matched
                          ? "历史引用"
                          : "未匹配"}{" "}
                    · {q.quote}
                  </p>
                ))}
                {i.verdictNote && <p className={s.muted}>{i.verdictNote}</p>}
              </article>
            ))}
            {!run && <p className={s.muted}>先确认事实，再讨论意图。未确认的内容不会进入反推。</p>}
            {canEdit && (
              <div className={s.actions}>
                <button
                  className={s.btn}
                  disabled={
                    busy ||
                    !index.model ||
                    detail.evidenceCount < 3 ||
                    !detail.facts.some((f) => f.confirmedBy)
                  }
                  onClick={() => change("reverse", {})}
                >
                  {busy ? "正在处理…" : run ? "更新五问速览" : "生成五问速览"}
                </button>
              </div>
            )}
            {canEdit && (!index.model || detail.evidenceCount < 3) && (
              <p className={s.muted}>
                {!index.model ? "预览未连接付费模型。" : "至少需要三份证据。"}
              </p>
            )}
            <Link className={s.textbtn} href={`/c/${detail.id}/workbench`}>
              继续分析完整方案 →
            </Link>
          </section>
          <section id="verified" className={s.col}>
            <h2>
              所验 <small>事后回来核对</small>
            </h2>
            <div className={s.sig}>
              <span className={s.muted}>公开战报</span>
              <b>{detail.signal?.reportPublished ? "已有来源记录" : "尚未收录"}</b>
              <span className={s.muted}>未收录不代表没有发生。</span>
            </div>
            <div className={s.sig}>
              <span className={s.muted}>回验日期</span>
              <b>{detail.signal?.reviewDueAt || "反推后按结束日计算"}</b>
            </div>
            {[1, 2, 3].map((t) => {
              const h = caseHitRate(detail, t),
                current = hitRate(run?.inferences || [], t);
              return (
                <div className={s.sig} key={t}>
                  <span className={s.muted}>
                    {["", "推定", "推测", "臆测"][t]} · 本案历次命中率
                  </span>
                  <b>
                    {h.rate === null
                      ? `样本不足 · ${h.count}/5 条`
                      : `${Math.round(h.rate * 100)}%`}
                  </b>
                  <span className={s.muted}>
                    本次可判 {current.count} 条 · 本案累计 {h.count} 条，满 5 条显示比例
                  </span>
                </div>
              );
            })}
            <div className={s.actions}>
              <button
                className={cn("btn", "ghost", "small")}
                onClick={() =>
                  download(
                    `${detail.brandName}-${detail.title}.md`,
                    `# ${detail.brandName} · ${detail.title}\n\n${detail.start || "日期待核实"} / ${detail.dateBasis}\n\n## 所见\n${detail.facts.map((f) => `- ${f.key}：${f.value}（${f.confirmedBy ? "已确认" : "待确认"}；依据 ${f.evidenceIds.join(", ")}）`).join("\n")}\n\n## 所推\n${(run?.inferences || []).map((i) => `### ${i.question}\n${i.answer}\n${["", "推定", "推测", "臆测"][i.tier]}；${i.needsReview ? "依据有变，需复核 · 原回验 " : ""}${i.verdict || "未回验"}\n`).join("\n")}\n## 原始材料\n${detail.evidence.map((e) => `- ${e.id} / ${e.source} / ${e.observedAt}\n${e.url || ""}\n${e.text}`).join("\n")}\n`,
                  )
                }
              >
                导出 Markdown
              </button>
            </div>
          </section>
        </div>
      </>
    );
  }
  function calendar() {
    return (
      <ArchiveCalendar
        privateRooms={viewer.privateRooms}
        imageTools={preview && imagePreview && viewer.canEditArchive}
        insights={preview || index.model}
        preview={preview}
        cases={index.cases}
        brands={index.brands}
      />
    );
  }
  function compare() {
    return <CompareView index={index} select={select} saving={savingSelection} />;
  }
  function ask() {
    return (
      <ArchiveSearch
        allCases={index.cases}
        type={type}
        selected={index.preferences.compare}
        select={select}
        saving={savingSelection}
        query={query}
        setQuery={setQuery}
        filtered={filtered}
        filters={filters()}
      />
    );
  }
  return (
    <div className={cn("root", path === "/" ? "cabinetTheme" : "")}>
      <SiteHeader
        viewer={viewer}
        preview={preview}
        onIngest={() => setIngestOpen(true)}
        compareCount={index.preferences.compare.length}
      />
      <main className={s.main}>
        {path.startsWith("/c/") && searchParams.get("from") === "ask" && (
          <Link className={s.crumb} href={archiveSearchUrl(search.query, search.type)}>
            ← 返回检索结果
          </Link>
        )}
        {error && (
          <div className={s.error} role="alert">
            {error}{" "}
            <button className={s.textbtn} onClick={() => setError("")}>
              关闭
            </button>
          </div>
        )}
        {loading ? (
          <PageLoading />
        ) : loadError ? (
          <section className={s.empty} role="alert">
            <h1>资料暂时无法加载</h1>
            <p>{loadError}</p>
            <button
              onClick={() => {
                if (initialLoadError && (path === "/compare" || path.startsWith("/c/"))) {
                  router.refresh();
                  return;
                }
                setLoading(true);
                setLoadError("");
                setLoadAttempt((attempt) => attempt + 1);
              }}
            >
              重新加载
            </button>
          </section>
        ) : path.startsWith("/b/") ? (
          brandPage()
        ) : path.startsWith("/c/") ? (
          path.endsWith("/research") ? (
            researchPage()
          ) : (
            casePage()
          )
        ) : path === "/calendar" ? (
          calendar()
        ) : path === "/compare" ? (
          compare()
        ) : path === "/ask" ? (
          ask()
        ) : (
          cabinet()
        )}
      </main>

      {canEdit && ingestOpen && (
        <IngestModal
          scope={viewer.email || (preview ? "preview" : undefined)}
          initialJobId={resumeJobId}
          vision={index.vision}
          model={index.model}
          current={detail}
          onClose={() => {
            setIngestOpen(false);
            setResumeJobId(undefined);
          }}
          onSaved={(id) => {
            setIngestOpen(false);
            setResumeJobId(undefined);
            if (caseCounts || path === "/compare" || path.startsWith("/c/")) router.refresh();
            else refresh();
            if (path === "/c/" + id) {
              api<CaseRecord>("/api/archive/cases/" + id).then(setDetail);
            } else router.push("/c/" + id);
          }}
        />
      )}
      <dialog
        ref={lightRef}
        className={s.dialog}
        onCancel={() => setLightbox(null)}
        onClose={() => setLightbox(null)}
      >
        <div className={cn("dlg", "lightbox")}>
          {lightbox && (
            <>
              <div className={s.head}>
                <h2>原始材料</h2>
                <button className={s.textbtn} onClick={() => setLightbox(null)}>
                  关闭
                </button>
              </div>
              <p className={s.muted}>
                {lightbox.source} · 观察日期 {lightbox.observedAt}
              </p>
              {lightbox.blobKey && (
                /* Private evidence route; next/image optimization would change auth behavior. */ <img
                  alt="用户提交的原始证据"
                  src={`/api/archive/cases/${lightbox.caseId}/evidence/${lightbox.id}`}
                />
              )}{" "}
              {lightbox.url && (
                <a href={lightbox.url} target="_blank" rel="noopener noreferrer">
                  打开原链接 ↗
                </a>
              )}
              <pre>
                {lightbox.text || lightbox.verbatim.join("\n") || "这份材料没有可提取的文字。"}
              </pre>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}

export { AccountAuth as ArchiveLogin } from "./account-auth";

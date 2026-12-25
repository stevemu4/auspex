"use client";
import { findCases, parseQuestion } from "../../lib/intelligence/query";
import { readReply, connectionMessage } from "./archive-api";
import { archiveSearchUrl } from "../../lib/archive/search-state";
import { brandColor } from "../../lib/archive/brand-colors";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Sparkles, BarChart3, Lightbulb, Copy, Download, Check, Search } from "lucide-react";
import type { CaseSummary } from "../../lib/archive/domain";
import type { ExecutiveRadar, ForwardBrief, ResearchReport } from "../../lib/intelligence/engine";
import s from "./archive.module.css";
import hub from "./intelligence-hub.module.css";

type HubTab = "research" | "trends" | "concept";

export function ArchiveSearch({
  query,
  setQuery,
  allCases,
  filtered,
  filters,
  type,
  selected,
  select,
  saving,
}: {
  query: string;
  setQuery: (value: string) => void;
  filtered: CaseSummary[];
  allCases: CaseSummary[];
  filters: ReactNode;
  type: string;
  selected: string[];
  select: (id: string) => void;
  saving: boolean;
}) {
  const sp = useSearchParams();
  const [tab, setTab] = useState<HubTab>(
    sp.get("tab") === "concept" ? "concept" : sp.get("tab") === "trends" ? "trends" : "research",
  );
  const [lastReport, setReport] = useState<ResearchReport | null>(null);
  const [researchBusy, setResearchBusy] = useState(false);
  const [radar, setRadar] = useState<ExecutiveRadar | null>(null);

  // Forward Concept Generator state
  const [goal, setGoal] = useState("提升双杯客单与小红书自然晒单率");
  const [category, setCategory] = useState("柠檬茶 / 鲜果茶");
  const [season, setSeason] = useState("2027 春季樱花/青柚档");
  const [targetThreshold, setTargetThreshold] = useState("¥39 双杯套餐");
  const [focusIp, setFocusIp] = useState("东方器物 / 独立插画");
  const [lastBrief, setBrief] = useState<{ key: string; value: ForwardBrief } | null>(null);
  const briefKey = JSON.stringify([goal, category, season, targetThreshold, focusIp, selected]);
  const brief = lastBrief?.key === briefKey ? lastBrief.value : null;
  const [reportType, scope] = useState(type);
  const report = lastReport?.question === query.trim() && reportType === type ? lastReport : null;
  const [limit, more] = useState(40);
  const [error, setError] = useState("");
  const [retry, reload] = useState(0);
  const request = useRef(0);
  const [conceptBusy, setConceptBusy] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  useEffect(() => {
    const next = archiveSearchUrl(query, type);
    if (
      window.location.pathname === "/ask" &&
      next !== window.location.pathname + window.location.search &&
      tab === "research"
    )
      window.history.replaceState(null, "", next);
  }, [query, type, tab]);

  useEffect(() => {
    if (tab !== "trends" || radar) return;
    const ctrl = new AbortController();
    fetch("/api/intelligence", { cache: "no-store", signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((d) => {
        if (!ctrl.signal.aborted) setRadar(d);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError("趋势数据加载失败，暂无法核对全量记录。");
      });
    return () => ctrl.abort();
  }, [tab, radar, retry]);

  useEffect(() => {
    let active = true;
    try {
      if (
        tab === "research" &&
        query.trim() &&
        sessionStorage.getItem("auspex-last-report") === archiveSearchUrl(query, type)
      )
        queueMicrotask(() => {
          if (active) void runAiResearch(query, type);
        });
    } catch {}
    return () => {
      active = false;
    };
  }, [query, type, tab]);
  async function runAiResearch(q: string, filter: string) {
    const question = q.trim();
    if (!question) return;
    const id = ++request.current;
    setResearchBusy(true);
    setError("");
    setReport(null);
    try {
      const res = await fetch("/api/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "research", question, type: filter }),
      });
      const data = await readReply(res);
      if (id === request.current) {
        scope(filter);
        setReport(data);
        try {
          sessionStorage.setItem("auspex-last-report", archiveSearchUrl(question, filter));
        } catch {}
      }
    } catch (e) {
      if (id === request.current) setError(connectionMessage(e));
    } finally {
      if (id === request.current) setResearchBusy(false);
    }
  }
  async function runConceptGenerator() {
    setConceptBusy(true);
    setError("");
    setBrief(null);
    try {
      const res = await fetch("/api/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "concept",
          goal,
          category,
          season,
          targetThreshold,
          focusIp,
          referenceCaseIds: selected,
        }),
      });
      if (!res.ok) throw Error();
      setBrief({ key: briefKey, value: await res.json() });
    } catch {
      setError("草案生成失败，请核对下方案卷选择并重试。");
    } finally {
      setConceptBusy(false);
    }
  }
  function exportBrief(download: boolean) {
    if (!brief) return;
    if (download) {
      const blob = new Blob([brief.markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `AUSPEX-正向企划草案-${season}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      navigator.clipboard?.writeText(brief.markdown).then(() => {
        setCopiedMd(true);
        setTimeout(() => setCopiedMd(false), 1800);
      });
    }
  }

  const hits = findCases(filtered, query);
  const parsed = parseQuestion(query);
  const conditions = [parsed.relative || "", ...parsed.terms].filter(Boolean);
  const promptPresets = [
    "哪些品牌用了保温袋",
    "宋韵青瓷 特种纸 烫金包装",
    "返场 排队",
    new Date().toISOString().slice(0, 7),
  ];

  return (
    <>
      <div className={s.eyebrow}>INTELLIGENCE & RESEARCH HUB · 智能研究中枢</div>
      <h1>研究与企划工作台</h1>
      {error && (
        <p role="alert">
          {error}{" "}
          {tab === "trends" && (
            <button
              onClick={() => {
                setError("");
                reload((x) => x + 1);
              }}
            >
              重试
            </button>
          )}
        </p>
      )}
      <p className={s.muted}>
        可以直接提问。案卷按活动日匹配，「最近」指近 90
        天。企划使用固定模板生成参考提纲，供打样讨论。
      </p>

      <div className={hub.hubTabs} role="tablist" aria-label="研究模式切换">
        <button
          type="button"
          className={hub.hubTab}
          data-active={tab === "research"}
          onClick={() => {
            setError("");
            setTab("research");
          }}
        >
          <Search size={14} /> 跨库研究
        </button>
        <button
          type="button"
          className={hub.hubTab}
          data-active={tab === "trends"}
          onClick={() => {
            setError("");
            setTab("trends");
          }}
        >
          <BarChart3 size={14} /> 跨品牌规律与趋势
        </button>
        <button
          type="button"
          className={hub.hubTab}
          data-active={tab === "concept"}
          onClick={() => {
            setError("");
            setTab("concept");
          }}
        >
          <Lightbulb size={14} /> 正向企划 · 参考提纲
        </button>
      </div>

      {/* TAB 2: Cross-brand trends */}
      {tab === "trends" && (
        <section>
          {!radar ? (
            error ? null : (
              <p className={s.muted}>正在汇总跨品牌门槛、IP、包材工艺与消费者原声…</p>
            )
          ) : (
            <div className={hub.trendsGrid}>
              <div className={hub.trendBox}>
                <h3>价格与参与门槛分布</h3>
                <p className={s.muted}>{radar.scopeNotes.find((n) => n.startsWith("门槛统计"))}</p>
                {radar.trends.thresholdDistribution.map((b) => {
                  const max = Math.max(
                    ...radar.trends.thresholdDistribution.map((x) => x.count),
                    1,
                  );
                  return (
                    <div key={b.label} className={hub.barRow}>
                      <span>{b.label}</span>
                      <div className={hub.barTrack}>
                        <div
                          className={hub.barFill}
                          style={{ width: `${(b.count / max) * 100}%` }}
                        />
                      </div>
                      <strong>{b.count}</strong>
                    </div>
                  );
                })}
              </div>
              <div className={hub.trendBox}>
                <h3>IP 合作类型与自研占比</h3>
                {radar.trends.ipKinds.map((b) => {
                  const max = Math.max(...radar.trends.ipKinds.map((x) => x.count), 1);
                  return (
                    <div key={b.label} className={hub.barRow}>
                      <span>{b.label}</span>
                      <div className={hub.barTrack}>
                        <div
                          className={hub.barFill}
                          style={{
                            width: `${(b.count / max) * 100}%`,
                            background: "var(--ui-accent)",
                          }}
                        />
                      </div>
                      <strong>{b.count}</strong>
                    </div>
                  );
                })}
              </div>
              <div className={hub.trendBox}>
                <h3>高频包材材质与工艺</h3>
                {radar.trends.topCrafts.length === 0 ? (
                  <p className={s.muted}>暂无授权包材统计</p>
                ) : (
                  radar.trends.topCrafts.map((b) => {
                    const max = Math.max(...radar.trends.topCrafts.map((x) => x.count), 1);
                    return (
                      <div key={b.label} className={hub.barRow}>
                        <span>{b.label}</span>
                        <div className={hub.barTrack}>
                          <div
                            className={hub.barFill}
                            style={{ width: `${(b.count / max) * 100}%` }}
                          />
                        </div>
                        <strong>{b.count}</strong>
                      </div>
                    );
                  })
                )}
              </div>
              <div className={hub.trendBox}>
                <h3>小红书消费者原声分类</h3>
                {radar.trends.commentSignals.length === 0 ? (
                  <p className={s.muted}>暂无官号评论分类数据</p>
                ) : (
                  radar.trends.commentSignals.map((c) => {
                    const max = Math.max(...radar.trends.commentSignals.map((x) => x.count), 1);
                    return (
                      <div key={`${c.category}-${c.sentiment}`} className={hub.barRow}>
                        <span>
                          {c.category} ({c.sentiment})
                        </span>
                        <div className={hub.barTrack}>
                          <div
                            className={hub.barFill}
                            style={{
                              width: `${(c.count / max) * 100}%`,
                              background:
                                c.sentiment === "负"
                                  ? "var(--ui-danger)"
                                  : "var(--ui-accent-strong)",
                            }}
                          />
                        </div>
                        <strong>{c.count}</strong>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Forward Concept & Campaign Brief Generator */}
      {tab === "concept" && (
        <section>
          <div className={hub.conceptForm}>
            <div>
              <h2 style={{ margin: "0 0 4px", fontSize: 16 }}>从商业情报到正向企划草案</h2>
              <p className={s.muted} style={{ margin: 0 }}>
                按所选案卷或品类、档期和门槛关键词寻找参考。无匹配时仅生成待验证的灵感模板。
                {selected.length > 0 ? ` 当前已绑定对比台中的 ${selected.length} 份参考案卷。` : ""}
              </p>
            </div>
            <div className={hub.formGrid}>
              <label>
                核心生意目标
                <input value={goal} onChange={(e) => setGoal(e.target.value)} />
              </label>
              <label>
                主推饮品品类
                <input value={category} onChange={(e) => setCategory(e.target.value)} />
              </label>
              <label>
                目标档期 / 节点
                <input value={season} onChange={(e) => setSeason(e.target.value)} />
              </label>
              <label>
                目标双杯/礼遇门槛
                <input
                  maxLength={40}
                  value={targetThreshold}
                  onChange={(e) => setTargetThreshold(e.target.value)}
                />
              </label>
              <label>
                IP / 视觉方向倾向
                <input value={focusIp} onChange={(e) => setFocusIp(e.target.value)} />
              </label>
            </div>
            <div>
              <button
                type="button"
                className={hub.primaryBtn}
                disabled={conceptBusy}
                onClick={() => void runConceptGenerator()}
              >
                <Sparkles size={14} /> {conceptBusy ? "正在基于库内证据生成草案…" : "生成企划草案"}
              </button>
            </div>
          </div>

          {brief && (
            <article className={hub.reportCard}>
              <div className={hub.reportHead}>
                <div>
                  <h2>{brief.title}</h2>
                  <small className={s.muted}>{brief.engineNote}</small>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className={hub.secondaryBtn}
                    onClick={() => exportBrief(false)}
                  >
                    {copiedMd ? <Check size={13} /> : <Copy size={13} />}
                    {copiedMd ? "已复制" : "复制 Markdown"}
                  </button>
                  <button
                    type="button"
                    className={hub.primaryBtn}
                    onClick={() => exportBrief(true)}
                  >
                    <Download size={13} /> 导出企划文档
                  </button>
                </div>
              </div>

              <div className={hub.findingList}>
                {brief.concepts.map((c) => (
                  <div key={c.rank} className={hub.findingItem} data-layer="创意建议">
                    <div className={hub.findingBadges}>
                      <span className={hub.layerPill}>候选方案 0{c.rank} · 可验证假设</span>
                      <span className={hub.engineTag}>依据等级：{c.confidence}</span>
                      {c.citations.map((code) => (
                        <span key={code} className={hub.engineTag}>
                          出处 {code}
                        </span>
                      ))}
                    </div>
                    <strong>{c.name}</strong>
                    <p style={{ margin: 0, fontSize: 13 }}>{c.positioning}</p>
                    <p style={{ margin: 0, fontSize: 12, color: "var(--ui-muted)" }}>
                      抓手：{c.hook}
                    </p>
                  </div>
                ))}

                <div className={hub.findingItem} data-layer="客观事实">
                  <div className={hub.findingBadges}>
                    <span className={hub.layerPill}>包材与套餐工艺建议</span>
                  </div>
                  <p style={{ margin: 0, fontSize: 13 }}>{brief.mechanismSpec}</p>
                  <p style={{ margin: 0, fontSize: 12, color: "var(--ui-muted)" }}>
                    推荐形态：{brief.packagingSpec.recommendedForms.join(" ｜ ")} · 参考工艺线索：
                    {brief.packagingSpec.recommendedCrafts.join("、")}
                  </p>
                </div>

                {brief.riskWatchlist.map((r, i) => (
                  <div key={i} className={hub.findingItem} data-layer="样本解读">
                    <div className={hub.findingBadges}>
                      <span className={hub.layerPill}>风险与避坑提示</span>
                    </div>
                    <p style={{ margin: 0, fontSize: 13 }}>{r.text}</p>
                    {r.verifyMetric && (
                      <small style={{ color: "var(--ui-muted)" }}>
                        建议试点验证指标：{r.verifyMetric}
                      </small>
                    )}
                  </div>
                ))}
              </div>

              <div>
                <strong style={{ fontSize: 12, display: "block", marginBottom: 6 }}>
                  试点验证 Checklist：
                </strong>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "var(--ui-muted)" }}>
                  {brief.pilotMetrics.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>

              <div className={hub.citeRow}>
                {brief.citations.map((c) => (
                  <Link
                    key={c.code}
                    href={c.kind === "case" ? archiveSearchUrl(query, type, c.id) : c.href}
                    className={hub.citeLink}
                    prefetch={false}
                  >
                    [{c.code}] {c.brand} · {c.title}
                  </Link>
                ))}
              </div>
            </article>
          )}
        </section>
      )}

      {/* TAB 1: Cross-Module Research + Full Archive Search */}
      {tab === "research" && (
        <>
          <div className={s.searchTools} style={{ flexWrap: "wrap", maxWidth: "100%" }}>
            <div className={s.filters} style={{ flex: 1, flexWrap: "wrap", minWidth: 0 }}>
              <input
                id="archive-search"
                aria-label="搜索案卷或向 AUSPEX 提问"
                placeholder="输入关键词即时筛案卷，或点击「跨库智能研判」生成带出处报告…"
                style={{ minWidth: 0, flex: "1 1 220px" }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && query.trim()) {
                    e.preventDefault();
                    void runAiResearch(query, type);
                  }
                }}
              />
              <button
                type="button"
                className={hub.primaryBtn}
                disabled={researchBusy || !query.trim()}
                onClick={() => void runAiResearch(query, type)}
              >
                <Sparkles size={13} /> {researchBusy ? "研判中…" : "跨库智能研判"}
              </button>
              {query && (
                <button
                  type="button"
                  className={s.textbtn}
                  onClick={() => {
                    setQuery("");
                    setReport(null);
                  }}
                >
                  清空
                </button>
              )}
            </div>
            {filters}
          </div>

          {conditions.length > 0 && (
            <div
              className={s.filters}
              aria-label="已识别条件"
              style={{ flexWrap: "wrap", marginBottom: 10 }}
            >
              <small>同时匹配</small>
              {conditions.map((w, i) => (
                <button
                  type="button"
                  className={s.textbtn}
                  key={i}
                  aria-label={"移除条件 " + w}
                  onClick={() => {
                    setQuery(conditions.filter((_, k) => k !== i).join(" "));
                    more(40);
                  }}
                >
                  {w} ×
                </button>
              ))}
            </div>
          )}
          <div className={s.filters} aria-label="快捷研究问题">
            {promptPresets.map((tag) => (
              <button
                key={tag}
                type="button"
                className={s.textbtn}
                onClick={() => {
                  setQuery(tag);
                  void runAiResearch(tag, type);
                }}
              >
                ✦ {tag}
              </button>
            ))}
          </div>

          {report && (
            <article className={hub.reportCard} aria-label="跨模块智能研判结果">
              <div className={hub.reportHead}>
                <div>
                  <h2>研究结论：{report.question}</h2>
                  <small className={s.muted}>{report.engineNote}</small>
                </div>
                <span className={hub.engineTag}>
                  召回：案卷 {report.coverage.casesMatched}/{report.coverage.casesScanned} · 包材{" "}
                  {report.coverage.packagingMatched} · 官号 {report.coverage.xhsMatched}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 13 }}>{report.summary}</p>
              <div className={hub.findingList}>
                {report.findings.map((f, idx) => (
                  <div key={idx} className={hub.findingItem} data-layer={f.layer}>
                    <div className={hub.findingBadges}>
                      <span className={hub.layerPill}>
                        {f.layer}
                        {f.confidence ? ` · ${f.confidence}` : ""}
                      </span>
                      {f.citations.map((code) => (
                        <span key={code} className={hub.engineTag}>
                          出处 [{code}]
                        </span>
                      ))}
                    </div>
                    <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }}>{f.text}</p>
                    {f.verifyMetric && (
                      <small style={{ color: "var(--ui-muted)" }}>
                        待验证指标：{f.verifyMetric}
                      </small>
                    )}
                  </div>
                ))}
              </div>
              {report.citations.length > 0 && (
                <div className={hub.citeRow}>
                  {report.citations.map((c) => (
                    <Link
                      key={c.code}
                      href={c.kind === "case" ? archiveSearchUrl(query, type, c.id) : c.href}
                      className={hub.citeLink}
                      prefetch={false}
                    >
                      [{c.code}] {c.brand} · {c.title}
                    </Link>
                  ))}
                </div>
              )}
            </article>
          )}

          <p className={`${s.muted} ${s.tabular}`}>
            {hits.length
              ? `直接匹配 ${hits.length} 份案卷；点击查看原始依据。`
              : "暂无直接关键词匹配的案卷，可尝试点击「跨库智能研判」扩展召回。"}
          </p>
          <div className={s.selectionLine} role="status">
            <span>
              已选 {selected.length} / 3{" "}
              {saving ? " · 正在保存…" : selected.length === 3 ? " · 已选满" : ""}
            </span>
            <div className={s.tray}>
              {selected.map((id) => {
                const row = allCases.find((c) => c.id === id);
                return row ? (
                  <button
                    key={id}
                    title={row.brandName + " · " + row.title}
                    aria-label={"移出对比 " + row.brandName + " " + row.title}
                    onClick={() => select(id)}
                  >
                    <span>
                      {row.brandName} · {row.title}
                    </span>{" "}
                    ×
                  </button>
                ) : null;
              })}
            </div>
            {selected.length > 0 && !saving && (
              <Link prefetch={false} href="/compare">
                查看对比 →
              </Link>
            )}
          </div>
          <ul className={s.hits}>
            {hits.slice(0, limit).map((c) => (
              <li key={c.id} className={s.hitRow}>
                <Link
                  prefetch={false}
                  href={`/c/${encodeURIComponent(c.id)}?from=ask&q=${encodeURIComponent(query)}&type=${encodeURIComponent(type)}`}
                >
                  <span className={s.hitBrand} style={{ color: brandColor(c.brandName) }}>
                    {c.brandName}
                  </span>
                  <strong>{c.title}</strong>
                  <small>
                    {c.type} · {c.start || "日期待核"} · {c.threshold || c.mechanic || "详见案卷"}
                  </small>
                </Link>
                <button
                  type="button"
                  className={s.textbtn}
                  disabled={!selected.includes(c.id) && selected.length >= 3}
                  onClick={() => select(c.id)}
                >
                  {selected.includes(c.id) ? "已选对比" : "+ 对比"}
                </button>
              </li>
            ))}
          </ul>
          {hits.length > limit && (
            <button className={hub.primaryBtn} onClick={() => more(limit + 40)}>
              再看 {Math.min(40, hits.length - limit)} 份
            </button>
          )}
        </>
      )}
    </>
  );
}

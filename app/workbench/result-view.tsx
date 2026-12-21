"use client";
import {
  referenceLines,
  archiveTarget,
  type ReferenceContext,
} from "../../shared/section-references";
import { useState, useRef, useEffect } from "react";
import { CONFIDENCE_LABEL, type BriefResult, type Confidence } from "./types";
function tierClass(confidence?: Confidence) {
  return confidence === "推定" ? "inferred" : confidence === "推测" ? "suspected" : "speculative";
}

function ConfidenceTag({ value }: { value?: Confidence }) {
  return value ? <span className={`tier ${tierClass(value)}`}>{value}</span> : null;
}

function Block({
  title,
  leftTitle,
  leftItems,
  leftClass,
  rightTitle,
  rightItems,
  rightClass,
}: {
  title: string;
  leftTitle: string;
  leftItems: string[];
  leftClass: string;
  rightTitle: string;
  rightItems: string[];
  rightClass: string;
}) {
  const renderItems = (items: string[]) =>
    items.length ? (
      items.map((item, index) => (
        <div className="block-item" key={`${item}-${index}`}>
          {item}
        </div>
      ))
    ) : (
      <div className="block-item">—</div>
    );
  return (
    <div className="analysis-block">
      <div className="block-heading">
        <p className="eyebrow">{title}</p>
      </div>
      <div className="block-columns">
        <div className={`block-column ${leftClass}`}>
          <div className="column-heading">{leftTitle}</div>
          {renderItems(leftItems)}
        </div>
        <div className={`block-column ${rightClass}`}>
          <div className="column-heading">{rightTitle}</div>
          {renderItems(rightItems)}
        </div>
      </div>
    </div>
  );
}

export function ResultView({
  references,
  result,
  copyLabel,
  onCopy,
  onExportPdf,
  onExportMarkdown,
  onReset,
}: {
  result: BriefResult;
  references?: ReferenceContext;
  copyLabel: string;
  onCopy: () => void;
  onExportPdf: () => void;
  onExportMarkdown: () => void;
  onReset: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"overview" | "chapters" | "activation" | "audit">(
    "overview",
  );
  const [activeChapter, setActiveChapter] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const overall = result.overall_confidence || "medium";
  const summary = result.executive_summary || result.summary;
  const snapshot = result.project_snapshot;
  const strategy = result.strategy_architecture;
  const sections = result.sections || [];
  const chapter = sections[Math.min(activeChapter, Math.max(0, sections.length - 1))];
  const tabs = [
    { id: "overview" as const, label: "总览", meta: "目标与策略" },
    { id: "chapters" as const, label: "方案章节", meta: `${sections.length || 0} 章` },
    { id: "activation" as const, label: "执行系统", meta: "人群与传播" },
    { id: "audit" as const, label: "证据审计", meta: "矛盾与噪声" },
  ];

  useEffect(() => {
    if (!exportOpen) return;
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [exportOpen]);

  return (
    <article className="result result-experience">
      <header className="result-command">
        <div className="result-command-copy">
          <p className="result-kicker">AUSPEX · 推测版营销方案</p>
          <div className="result-title-row">
            <h1>{result.campaign_name || result.brand || "反推版营销方案"}</h1>
            <span className={`confidence-chip ${overall}`}>{CONFIDENCE_LABEL[overall]}</span>
          </div>
          <p className="result-sub">{result.brand ? `${result.brand} · ` : ""}基于证据的推测</p>
        </div>
        <div className="result-tools">
          <button type="button" onClick={onCopy}>
            {copyLabel}
          </button>
          <div className="export-control" ref={exportMenuRef}>
            <button
              type="button"
              className={exportOpen ? "export-trigger active" : "export-trigger"}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((value) => !value)}
            >
              导出文档 <span aria-hidden="true">⌄</span>
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onExportPdf();
                  }}
                >
                  <span className="export-format">PDF</span>
                  <span>
                    <b>导出完整 PDF</b>
                    <small>排版后的整份方案，适合发送与归档</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onExportMarkdown();
                  }}
                >
                  <span className="export-format">MD</span>
                  <span>
                    <b>下载 Markdown</b>
                    <small>可继续编辑，也适合导入知识库</small>
                  </span>
                </button>
              </div>
            )}
          </div>
          <button type="button" className="result-new" onClick={onReset}>
            新建分析
          </button>
        </div>
      </header>

      <nav className="result-tabs" role="tablist" aria-label="方案阅读方式">
        {tabs.map((tab, index) => (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={activeTab === tab.id ? "active" : ""}
            onClick={() => setActiveTab(tab.id)}
            key={tab.id}
          >
            <span>{String(index + 1).padStart(2, "0")}</span>
            <b>{tab.label}</b>
            <small>{tab.meta}</small>
          </button>
        ))}
      </nav>

      <div className="result-stage">
        {activeTab === "overview" && (
          <div className="result-tab-panel overview-panel" role="tabpanel">
            {summary && <p className="result-summary executive-summary">{summary}</p>}

            {snapshot && (
              <section className="snapshot-panel">
                <div className="snapshot-heading">
                  <span>00</span>
                  <div>
                    <p className="eyebrow">项目信息</p>
                    <h2>这套动作表面上是什么</h2>
                  </div>
                </div>
                <div className="snapshot-grid">
                  <div>
                    <span>项目类型</span>
                    <strong>{snapshot.project_type || "未知"}</strong>
                  </div>
                  <div>
                    <span>推定周期</span>
                    <strong>{snapshot.timing || "未知"}</strong>
                  </div>
                  <div>
                    <span>预算量级</span>
                    <strong>{snapshot.budget_level || "未知"}</strong>
                  </div>
                  <div className="snapshot-theme">
                    <span>推定主题</span>
                    <strong>{snapshot.inferred_theme || "未识别"}</strong>
                  </div>
                </div>
                {!!snapshot.core_mechanism?.length && (
                  <div className="mechanism-row">
                    <span>核心玩法</span>
                    {snapshot.core_mechanism.map((item, index) => (
                      <b key={`${item}-${index}`}>{item}</b>
                    ))}
                  </div>
                )}
              </section>
            )}

            <div className="overview-grid">
              {!!result.business_objectives?.length && (
                <section className="objectives-panel">
                  <div className="panel-title">
                    <p className="eyebrow">意图候选</p>
                    <h2>它真正想解决什么</h2>
                  </div>
                  <div className="objective-list">
                    {result.business_objectives.map((item, index) => (
                      <div className="objective-item" key={`${item.objective}-${index}`}>
                        <span className="objective-rank">
                          {String(item.rank || index + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <div className="objective-title">
                            <h3>{item.objective}</h3>
                            <ConfidenceTag value={item.confidence} />
                          </div>
                          {item.rationale && <p>{item.rationale}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {strategy && (
                <section className="strategy-panel">
                  <div className="panel-title inverse">
                    <p className="eyebrow">策略结构</p>
                    <h2>{strategy.master_idea || "策略主张尚未识别"}</h2>
                  </div>
                  <div className="strategy-opportunity">
                    <span>核心机会</span>
                    <p>{strategy.core_opportunity || "证据不足，暂无法形成可靠机会点。"}</p>
                  </div>
                  <div className="strategy-grid">
                    <div>
                      <span>叙事逻辑</span>
                      <p>{strategy.narrative_logic || "未知"}</p>
                    </div>
                    <div>
                      <span>产品角色</span>
                      <p>{strategy.product_story || "未知"}</p>
                    </div>
                    <div>
                      <span>体验角色</span>
                      <p>{strategy.experience_role || "未知"}</p>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {activeTab === "chapters" && (
          <div className="result-tab-panel chapter-reader" role="tabpanel">
            {sections.length ? (
              <>
                <nav className="chapter-index" aria-label="方案章节">
                  <p className="eyebrow">方案章节</p>
                  {sections.map((section, index) => (
                    <button
                      type="button"
                      className={activeChapter === index ? "active" : ""}
                      onClick={() => setActiveChapter(index)}
                      key={`${section.id || section.title}-${index}`}
                    >
                      <span>{section.n || String(index + 1).padStart(2, "0")}</span>
                      <b>{section.title}</b>
                      <ConfidenceTag value={section.confidence} />
                    </button>
                  ))}
                </nav>
                {chapter && (
                  <section className="chapter-canvas">
                    <header>
                      <span>{chapter.n || String(activeChapter + 1).padStart(2, "0")}</span>
                      <div>
                        <p className="eyebrow">本章推断</p>
                        <h2>{chapter.title}</h2>
                      </div>
                      <ConfidenceTag value={chapter.confidence} />
                    </header>
                    <p className="chapter-conclusion">
                      {chapter.conclusion || chapter.content || "—"}
                    </p>
                    {!!chapter.reasoning?.length && (
                      <div className="reasoning-chain">
                        <span>推导链</span>
                        {chapter.reasoning.map((item, itemIndex) => (
                          <div key={`${item}-${itemIndex}`}>
                            <i>{itemIndex + 1}</i>
                            <p>{item}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    <details>
                      <summary>
                        回看生成时输入 ·{" "}
                        {chapter.inputReferences?.length ? "关键词定位，需核原件" : "依据待核"}
                      </summary>
                      {referenceLines(chapter.inputReferences).map((text, index) => (
                        <p style={{ overflowWrap: "anywhere" }} key={index}>
                          {text}
                        </p>
                      ))}
                      {chapter.inputReferences?.map((r, i) => {
                        const target = archiveTarget(r, references);
                        return target ? (
                          <p key={"source" + i}>
                            <a href={target.path}>{target.caption} · 查看事实及材料 ↗</a>
                          </p>
                        ) : null;
                      })}
                    </details>
                    <div className="section-meta">
                      {!!chapter.evidence?.length && (
                        <div className="evidence-tags">
                          <span className="evidence-label">依据关键词</span>
                          {chapter.evidence.map((item, itemIndex) => (
                            <span className="evidence-tag" key={`${item}-${itemIndex}`}>
                              {item}
                            </span>
                          ))}
                        </div>
                      )}
                      {!!chapter.unknowns?.length && (
                        <div className="unknowns">
                          <span>待验证</span>
                          {chapter.unknowns.map((item, itemIndex) => (
                            <em key={`${item}-${itemIndex}`}>{item}</em>
                          ))}
                        </div>
                      )}
                    </div>
                    <footer className="chapter-navigation">
                      <button
                        type="button"
                        disabled={activeChapter === 0}
                        onClick={() => setActiveChapter((index) => Math.max(0, index - 1))}
                      >
                        ← 上一章
                      </button>
                      <span>
                        {activeChapter + 1} / {sections.length}
                      </span>
                      <button
                        type="button"
                        disabled={activeChapter === sections.length - 1}
                        onClick={() =>
                          setActiveChapter((index) => Math.min(sections.length - 1, index + 1))
                        }
                      >
                        下一章 →
                      </button>
                    </footer>
                  </section>
                )}
              </>
            ) : (
              <div className="tab-empty">没有足够证据生成方案章节。</div>
            )}
          </div>
        )}

        {activeTab === "activation" && (
          <div className="result-tab-panel activation-reader" role="tabpanel">
            {!result.audience_segments?.length &&
              !result.activation_modules?.length &&
              !result.rollout?.length && (
                <div className="tab-empty">
                  当前证据不足以还原人群分层、执行模块或传播节奏，可补充更多触点后重新生成。
                </div>
              )}
            {!!result.audience_segments?.length && (
              <section className="matrix-panel">
                <div className="panel-title">
                  <p className="eyebrow">目标人群</p>
                  <h2>不同的人，被什么击中</h2>
                </div>
                <div className="audience-grid">
                  {result.audience_segments.map((item, index) => (
                    <article key={`${item.name}-${index}`}>
                      <div className="matrix-card-head">
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        <h3>{item.name}</h3>
                        <ConfidenceTag value={item.confidence} />
                      </div>
                      {item.profile && <p className="audience-profile">{item.profile}</p>}
                      <dl>
                        <dt>真实张力</dt>
                        <dd>{item.tension || "未知"}</dd>
                        <dt>内容触发</dt>
                        <dd>{item.trigger || "未知"}</dd>
                        <dt>主要渠道</dt>
                        <dd>{item.channels || "未知"}</dd>
                      </dl>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {!!result.activation_modules?.length && (
              <section className="matrix-panel">
                <div className="panel-title">
                  <p className="eyebrow">执行模块</p>
                  <h2>每个模块在策略里承担什么</h2>
                </div>
                <div className="activation-grid">
                  {result.activation_modules.map((item, index) => (
                    <article key={`${item.module}-${index}`}>
                      <div className="matrix-card-head">
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        <h3>{item.module}</h3>
                        <ConfidenceTag value={item.confidence} />
                      </div>
                      <p className="module-role">{item.role || "作用未知"}</p>
                      <p>{item.execution || "执行方式证据不足"}</p>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {!!result.rollout?.length && (
              <section className="rollout-panel">
                <div className="panel-title">
                  <p className="eyebrow">传播节奏</p>
                  <h2>什么时候，用什么内容，完成什么任务</h2>
                </div>
                <div className="rollout-table">
                  <div className="rollout-head">
                    <span>阶段</span>
                    <span>时间</span>
                    <span>阶段目标</span>
                    <span>渠道与内容</span>
                    <span>权重</span>
                  </div>
                  {result.rollout.map((item, index) => (
                    <div className="rollout-row" key={`${item.phase}-${index}`}>
                      <div>
                        <b>{item.phase}</b>
                        <ConfidenceTag value={item.confidence} />
                      </div>
                      <span>{item.timing || "未知"}</span>
                      <span>{item.objective || "未知"}</span>
                      <span>
                        <b>{item.channels || "渠道未知"}</b>
                        {item.content && <small>{item.content}</small>}
                      </span>
                      <span>{item.weight || "未知"}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === "audit" && (
          <div className="result-tab-panel audit-reader" role="tabpanel">
            <section className="audit-panel">
              <div className="panel-title">
                <p className="eyebrow">证据审计</p>
                <h2>哪些能信，哪些还不能信</h2>
              </div>
              {result.coherence && (
                <Block
                  title="动作自洽性"
                  leftTitle="自洽"
                  leftItems={result.coherence.consistent || []}
                  leftClass="positive"
                  rightTitle="矛盾点"
                  rightItems={result.coherence.contradictions || []}
                  rightClass="negative"
                />
              )}
              {result.signal_noise && (
                <Block
                  title="信号 / 噪声 · 别过拟合"
                  leftTitle="信号 · 值得深挖"
                  leftItems={result.signal_noise.signal || []}
                  leftClass="signal"
                  rightTitle="噪声 · 别过度解读"
                  rightItems={result.signal_noise.noise || []}
                  rightClass="noise"
                />
              )}
              {!!result.hidden_flags?.length && (
                <div className="flags">
                  <p className="eyebrow">隐藏目标 / 约束 / 盲点</p>
                  {result.hidden_flags.map((flag, index) => (
                    <div className="flag-item" key={`${flag}-${index}`}>
                      <span className="flag-index">{String(index + 1).padStart(2, "0")}</span>
                      <span>{flag}</span>
                    </div>
                  ))}
                </div>
              )}
              {!result.coherence &&
                !result.signal_noise &&
                !result.hidden_flags?.length &&
                !result.intel_value && (
                  <div className="tab-empty">当前方案未返回可审计的矛盾点或噪声条目。</div>
                )}
            </section>
            {result.intel_value && (
              <div className="intel-card">
                <p className="eyebrow">情报价值</p>
                <p>{result.intel_value}</p>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="disclaimer">行为对意图欠定，此重建为线索而非结论 · AUSPEX</div>
    </article>
  );
}

"use client";
import { useId, useRef, type CSSProperties, type Ref } from "react";
import type { CaseRecord, Evidence } from "../../lib/archive/domain";
import {
  activityContent,
  activityDate,
  sourcePublication,
  sourceUrl,
  type ActivityField,
} from "../../lib/archive/activity-view";
import { brandColor } from "../../lib/archive/brand-colors";
import s from "./activity-detail.module.css";
import { EvidenceGallery } from "./evidence-gallery";
import { CampaignTimeline } from "./campaign-timeline";

export function ActivityDetail({
  record,
  review,
  embedded = false,
  headingRef,
  headingId,
  onAnalyze,
  onManage,
}: {
  record: CaseRecord;
  review?: React.ReactNode;
  embedded?: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  headingId?: string;
  onAnalyze?: () => void;
  onManage?: () => void;
}) {
  const content = activityContent(record);
  const missing = [
    content.theme,
    content.product,
    content.packaging,
    content.merch,
    content.mechanic,
  ]
    .filter((value) => !value.text)
    .map((value) => value.label);
  const prefix = useId();
  const sourceRefs = useRef<Record<string, HTMLDetailsElement | null>>({});
  const sourceNumber = (id: string) => record.evidence.findIndex((e) => e.id === id) + 1;
  function reveal(id: string) {
    const el = sourceRefs.current[id];
    if (!el) return;
    el.open = true;
    let ancestor = el.parentElement?.closest("details");
    while (ancestor) {
      ancestor.open = true;
      ancestor = ancestor.parentElement?.closest("details");
    }
    el.scrollIntoView({
      block: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    el.querySelector("summary")?.focus({ preventScroll: true });
  }
  function field(value: ActivityField, empty?: string) {
    if (!value.text && !empty) return null;
    return (
      <div className={s.field} data-empty={!value.text || undefined} key={value.label}>
        <dt>
          {value.label}
          {value.confirmed && <small>已确认</small>}
        </dt>
        <dd>
          {value.text || empty}
          {value.evidenceIds.map((id) => (
            <button
              className={s.citation}
              key={id}
              aria-label={`查看来源 ${sourceNumber(id)}`}
              onClick={() => reveal(id)}
            >
              {sourceNumber(id)}
            </button>
          ))}
        </dd>
      </div>
    );
  }
  function source(e: Evidence) {
    const url = sourceUrl(e.url);
    return (
      <details
        key={e.id}
        className={s.source}
        ref={(el) => {
          sourceRefs.current[e.id] = el;
        }}
      >
        <summary>
          <span>{String(sourceNumber(e.id)).padStart(2, "0")}</span>
          <strong>
            {e.source.replace(/^[SO]\d{3}\s*[·：:]\s*/, "").replace(/｜来源报道$/, "")}
          </strong>
          <small>{url ? "公开来源" : e.kind === "image" ? "图片材料" : "原始记录"}</small>
        </summary>
        <div className={s.sourceBody}>
          <p>
            {sourcePublication(e)
              ? `发布于 ${sourcePublication(e)}`
              : `收录观察日期 ${e.observedAt?.slice(0, 10) || "未记录"}`}
          </p>
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer">
              打开原始来源 ↗
            </a>
          )}
          {e.text && <p className={s.sourceText}>{e.text}</p>}
        </div>
      </details>
    );
  }
  return (
    <div
      className={s.detail}
      data-embedded={embedded || undefined}
      style={{ "--activity-color": brandColor(record.brandName) } as CSSProperties}
    >
      <header className={s.hero}>
        <div className={s.kicker}>
          <span>活动档案</span>
          <span>
            {record.type}
            {record.campaign?.category && record.campaign.category !== record.type
              ? " · " + record.campaign.category
              : ""}
          </span>
        </div>
        <dl className={s.metadata}>
          <div>
            <dt>品牌</dt>
            <dd>{record.brandName}</dd>
          </div>
          <div>
            <dt>日期</dt>
            <dd>{record.campaign ? "按下方阶段分别记录" : activityDate(record)}</dd>
          </div>
          <div>
            <dt>营销类型</dt>
            <dd>{record.campaign?.category || record.type}</dd>
          </div>
        </dl>
        <h1 id={headingId} ref={headingRef} tabIndex={-1}>
          {record.title}
        </h1>
        {content.overview.text && (
          <div className={s.overview}>
            <p>{content.overview.text}</p>
            <span>
              {content.overview.confirmed ? "项目概况已确认" : "公开资料整理 · 内容待复核"}
            </span>
          </div>
        )}
      </header>
      <nav aria-label="案卷目录" className={s.jump}>
        {[content.theme, content.product, content.elements, content.partner].some(
          (v) => v.text,
        ) && <a href={"#" + prefix + "-product"}>主题与产品</a>}
        {(content.images.length > 0 ||
          [content.packaging, content.merch, content.materialNote, content.visual].some(
            (v) => v.text,
          )) && <a href={"#" + prefix + "-materials"}>杯材与周边</a>}
        {[content.mechanic, content.channels, content.scope, content.timeline].some(
          (v) => v.text,
        ) && <a href={"#" + prefix + "-mechanism"}>玩法与传播</a>}
        <a href={"#" + prefix + "-sources"}>日期与来源 ↓</a>
      </nav>
      {review}
      {record.campaign?.reviewNote && <p>{record.campaign.reviewNote}</p>}
      {missing.length > 0 && (
        <p className={s.missing}>待补：{missing.join("、")}。已有资料见下方。</p>
      )}
      <CampaignTimeline record={record} />
      {[content.theme, content.product, content.elements, content.partner].some(
        (value) => value.text,
      ) && (
        <section className={s.section} aria-labelledby={prefix + "-product"}>
          <header>
            <span>01</span>
            <h2 id={prefix + "-product"}>主题与产品</h2>
          </header>
          <dl className={s.productGrid}>
            {field(content.theme)}
            {field(content.product)}
            {field(content.elements)}
            {field(content.partner)}
          </dl>
        </section>
      )}
      {(content.images.length > 0 ||
        [content.packaging, content.merch, content.materialNote, content.visual].some(
          (value) => value.text,
        )) && (
        <section className={s.section} aria-labelledby={prefix + "-materials"}>
          <header>
            <span>02</span>
            <h2 id={prefix + "-materials"}>杯材与周边</h2>
          </header>
          <EvidenceGallery caseId={record.id} images={content.images} />
          <dl className={s.materialGrid}>
            {field(content.packaging)}
            {field(content.merch)}
            {content.materialNote.text && (
              <div className={s.materialNote}>
                <dt>已记录物料</dt>
                <dd>
                  {content.materialNote.text}
                  {content.materialNote.evidenceIds.map((id) => (
                    <button
                      key={id}
                      className={s.citation}
                      onClick={() => reveal(id)}
                      aria-label={`查看来源 ${sourceNumber(id)}`}
                    >
                      {sourceNumber(id)}
                    </button>
                  ))}
                </dd>
              </div>
            )}
            {field(content.visual)}
          </dl>
        </section>
      )}
      {[content.mechanic, content.channels, content.scope, content.timeline].some(
        (value) => value.text,
      ) && (
        <section className={s.section} aria-labelledby={prefix + "-mechanism"}>
          <header>
            <span>03</span>
            <h2 id={prefix + "-mechanism"}>玩法与传播</h2>
          </header>
          <dl className={s.rows}>
            {field(content.mechanic)}
            {field(content.channels)}
            {field(content.scope)}
            {!record.campaign && field(content.timeline)}
          </dl>
        </section>
      )}
      <section className={s.section} aria-labelledby={prefix + "-sources"}>
        <header>
          <span>04</span>
          <h2 id={prefix + "-sources"}>日期与来源</h2>
          <small>{content.sources.length} 个公开链接</small>
        </header>
        <dl className={s.dateBasis}>
          {field(
            content.dateBasis,
            record.start
              ? `当前记录日期依据：${record.dateBasis}`
              : "尚未核实具体日期，未补造活动首日。",
          )}
        </dl>
        <div>{content.sources.map(source)}</div>
        <details className={s.notes}>
          <summary>资料说明与待补信息</summary>
          <div>
            {content.unknown.text && <p>{content.unknown.text}</p>}
            {content.results.text && <p>公开效果：{content.results.text}</p>}
            {record.imported && (
              <p>
                原记录状态：{record.imported.status}
                。收录不等于人工确认，分析判断请进入独立工作台查看。
              </p>
            )}
            {[...content.raw, ...content.images].map(source)}
            {!record.evidence.length && <p>还没有附来源材料。</p>}
          </div>
        </details>
      </section>
      {(onAnalyze || onManage) && (
        <footer className={s.footer}>
          <p>需要进一步研究这次动作？</p>
          <div>
            {onAnalyze && <button onClick={onAnalyze}>带入分析工作台 ↗</button>}
            {onManage && <button onClick={onManage}>维护资料</button>}
          </div>
        </footer>
      )}
    </div>
  );
}

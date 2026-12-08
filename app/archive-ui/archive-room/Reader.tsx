"use client";

import { forwardRef, useEffect, useRef, type KeyboardEvent } from "react";
import styles from "./ArchiveRoom.module.css";
import { ActivityDetail } from "../activity-detail";
import type { CaseRef, Dossier, InferenceLevel, VerificationStatus } from "./types";

export const LEVEL_LABEL: Record<InferenceLevel, { name: string; hint: string }> = {
  presumed: { name: "推定", hint: "多份来源相互印证" },
  speculative: { name: "推测", hint: "有迹象，缺直接证据" },
  conjecture: { name: "臆测", hint: "经验判断，待回验" },
};

export const VERIFY_LABEL: Record<VerificationStatus, string> = {
  verified: "已回验",
  partial: "部分回验",
  pending: "待回验",
  unverifiable: "无法回验",
};

export function formatDate(iso: string, withYear = true) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return "未注明";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return withYear ? `${y}.${m}.${d}` : `${m}.${d}`;
}

/* ------------------------------------------------------------------ */
/* 卷夹内页：品牌目录（桌面端位于展开后的左页，也用于封面背面）        */
/* ------------------------------------------------------------------ */

interface CaseIndexProps {
  dossier: Dossier;
  activeIndex: number;
  onChange?: (index: number) => void;
  /** 装饰副本（封面背面）不参与交互与读屏 */
  decorative?: boolean;
  variant: "page" | "strip";
  idPrefix: string;
  panelId?: string;
}

export function CaseIndex({
  dossier,
  activeIndex,
  onChange,
  decorative,
  variant,
  idPrefix,
  panelId,
}: CaseIndexProps) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onChange) return;
    const n = dossier.cases.length;
    let next = -1;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (activeIndex + 1) % n;
    if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (activeIndex - 1 + n) % n;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(next);
    tabRefs.current[next]?.focus();
  };

  const list = (
    <div
      className={variant === "page" ? styles.caseList : styles.caseStrip}
      role={decorative ? undefined : "tablist"}
      aria-label={decorative ? undefined : `${dossier.brand} 的案例`}
      aria-orientation={variant === "page" ? "vertical" : "horizontal"}
      onKeyDown={decorative ? undefined : onKeyDown}
    >
      {dossier.cases.map((c, i) => {
        const active = i === activeIndex;
        return (
          <button
            key={c.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role={decorative ? undefined : "tab"}
            id={`${idPrefix}-tab-${c.id}`}
            aria-selected={decorative ? undefined : active}
            aria-controls={decorative ? undefined : (panelId ?? `${idPrefix}-panel`)}
            tabIndex={decorative ? -1 : active ? 0 : -1}
            className={styles.caseTab}
            data-active={active || undefined}
            onClick={() => onChange?.(i)}
          >
            <span className={styles.caseTabDate}>{c.dateLabel || formatDate(c.date)}</span>
            <span className={styles.caseTabTitle}>{c.title}</span>
            <span className={styles.caseTabMeta}>
              {c.activityType}
              <span
                className={styles.caseTabStatus}
                data-status={c.materialStatus === "thin" ? "thin" : c.verification.status}
              >
                {c.loadState === "loading"
                  ? "查看详情"
                  : c.loadState === "error"
                    ? "加载失败"
                    : c.tableStatus
                      ? "资料已收录"
                      : c.materialStatus === "thin"
                        ? "待补资料"
                        : "查看动作"}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );

  if (variant === "strip") return list;

  const totalSources = dossier.cases.reduce((s, c) => s + (c.sourceCount ?? c.sources.length), 0);
  return (
    <div className={styles.indexInner}>
      <p className={styles.indexCategory}>{dossier.category}</p>
      <h2 className={styles.indexBrand}>{dossier.brand}</h2>
      <p className={styles.indexStats}>
        {dossier.cases.length} 份案例，共 {totalSources} 份来源
      </p>
      {dossier.fictional && <p className={styles.stamp}>本地预览</p>}
      {list}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 纸页：单个案例                                                      */
/* ------------------------------------------------------------------ */

interface CasePaperProps {
  onRetry?: (id: string) => void;
  dossier: Dossier;
  caseIndex: number;
  onCaseChange: (index: number) => void;
  onOpenFullCase?: (ref: CaseRef) => void;
  onAnalyze?: (ref: CaseRef) => void;
  onIntake?: (ref?: CaseRef) => void;
  idPrefix: string;
}

export const CasePaper = forwardRef<HTMLHeadingElement, CasePaperProps>(function CasePaper(
  { dossier, caseIndex, onCaseChange, onOpenFullCase, onAnalyze, onIntake, onRetry, idPrefix },
  headingRef,
) {
  const c = dossier.cases[caseIndex];
  const ref: CaseRef = { dossierId: dossier.id, caseId: c.id };
  const scrollRef = useRef<HTMLDivElement>(null);
  const n = dossier.cases.length;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [c.id]);

  return (
    <div className={styles.paperScroll} ref={scrollRef}>
      <div className={styles.stripWrap}>
        <CaseIndex
          dossier={dossier}
          activeIndex={caseIndex}
          onChange={onCaseChange}
          variant="strip"
          idPrefix={`${idPrefix}-m`}
          panelId={`${idPrefix}-panel`}
        />
      </div>
      <article
        key={c.id}
        className={styles.paperBody}
        id={`${idPrefix}-panel`}
        role="tabpanel"
        aria-labelledby={`${idPrefix}-title`}
      >
        {c.record && c.loadState === "ready" ? (
          <ActivityDetail
            record={c.record}
            embedded
            headingRef={headingRef}
            headingId={`${idPrefix}-title`}
            onAnalyze={onAnalyze ? () => onAnalyze(ref) : undefined}
            onManage={onIntake ? () => onIntake(ref) : undefined}
          />
        ) : (
          <div className={styles.thinNotice} role={c.loadState === "error" ? "alert" : "status"}>
            <h2 id={`${idPrefix}-title`} ref={headingRef} tabIndex={-1}>
              {c.title}
            </h2>
            {c.loadState === "error" ? (
              <>
                <p>{c.loadError || "活动资料加载失败"}</p>
                <button onClick={() => onRetry?.(c.id)}>重新加载</button>
              </>
            ) : (
              <p>正在打开活动资料…</p>
            )}
          </div>
        )}
        <footer className={styles.paperFoot}>
          <div className={styles.primaryActions}>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => onOpenFullCase?.(ref)}
            >
              独立阅读此动作 ↗
            </button>
          </div>
          {n > 1 && (
            <div className={styles.pager}>
              <button
                type="button"
                className={styles.pagerButton}
                onClick={() => onCaseChange((caseIndex - 1 + n) % n)}
              >
                上一条动作
              </button>
              <span>
                {caseIndex + 1} / {n}
              </span>
              <button
                type="button"
                className={styles.pagerButton}
                onClick={() => onCaseChange((caseIndex + 1) % n)}
              >
                下一条动作
              </button>
            </div>
          )}
        </footer>
      </article>
    </div>
  );
});

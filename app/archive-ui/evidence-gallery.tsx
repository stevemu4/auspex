"use client";
import { useEffect, useRef, useState, useId } from "react";
import type { Evidence } from "../../lib/archive/domain";
import { sourceUrl } from "../../lib/archive/activity-view";
import s from "./evidence-gallery.module.css";

export function EvidenceGallery({ caseId, images }: { caseId: string; images: Evidence[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null),
    [failed, setFailed] = useState<string[]>([]),
    [retryCounts, setRetryCounts] = useState<Record<string, number>>({});
  const dialog = useRef<HTMLDialogElement>(null),
    heading = useId();
  const src = (e: Evidence) =>
    `/api/archive/cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(e.id)}`;
  const title = (e: Evidence) => e.caption || e.source;
  const groupOrder = ["包材", "周边", "活动机制", "产品", "主视觉"];
  const sorted = [...images].sort(
    (a, b) =>
      (a.imageGroup ? groupOrder.indexOf(a.imageGroup) : 9) -
      (b.imageGroup ? groupOrder.indexOf(b.imageGroup) : 9),
  );
  const selected = selectedIndex !== null ? (sorted[selectedIndex] ?? null) : null;

  useEffect(() => {
    if (selectedIndex === null || sorted.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedIndex((i) => (i === null ? null : (i - 1 + sorted.length) % sorted.length));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedIndex((i) => (i === null ? null : (i + 1) % sorted.length));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedIndex, sorted.length]);

  if (!images.length) return null;
  return (
    <section className={s.gallery} aria-label="活动图片">
      <header>
        <strong>
          活动图片 <span>{images.length}</span>
        </strong>
        <small>点击放大 · 保留完整画面</small>
      </header>
      <div className={s.grid}>
        {sorted.map((e, index) => {
          const isFailed = failed.includes(e.id);
          const attempt = retryCounts[e.id] || 0;
          return (
            <figure key={e.id}>
              <button
                className={s.thumbnail}
                onClick={() => {
                  if (isFailed) {
                    setFailed((ids) => ids.filter((id) => id !== e.id));
                    setRetryCounts((prev) => ({ ...prev, [e.id]: (prev[e.id] || 0) + 1 }));
                    return;
                  }
                  setSelectedIndex(index);
                  if (dialog.current && !dialog.current.open) dialog.current.showModal();
                }}
                aria-label={isFailed ? `重试加载图片：${title(e)}` : `放大图片：${title(e)}`}
              >
                {isFailed ? (
                  <span className={s.failed}>图片加载失败，点击重试</span>
                ) : (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`${src(e)}?thumbnail=1${attempt ? `&r=${attempt}` : ""}`}
                      alt={title(e)}
                      loading="lazy"
                      decoding="async"
                      onError={() =>
                        setFailed((ids) => (ids.includes(e.id) ? ids : [...ids, e.id]))
                      }
                    />
                  </>
                )}
                <span className={s.zoom}>{isFailed ? "重试" : "放大 ↗"}</span>
              </button>
              <figcaption>
                {e.imageGroup && <small>{e.imageGroup}</small>}
                <strong>{title(e)}</strong>
                {e.imageReview === "machine" && <span>AI 自动配图 · 图注待复核</span>}
                {sourceUrl(e.url) && (
                  <a href={e.url} target="_blank" rel="noopener noreferrer">
                    来源报道 ↗
                  </a>
                )}
              </figcaption>
            </figure>
          );
        })}
      </div>
      <dialog
        ref={dialog}
        className={s.dialog}
        aria-labelledby={heading}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
        onClose={() => setSelectedIndex(null)}
      >
        <header>
          <strong id={heading}>
            {selected
              ? `${title(selected)}${sorted.length > 1 && selectedIndex !== null ? ` (${selectedIndex + 1} / ${sorted.length})` : ""}`
              : "活动图片"}
          </strong>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {sorted.length > 1 && selectedIndex !== null && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIndex((selectedIndex - 1 + sorted.length) % sorted.length)
                  }
                  aria-label="上一张图片"
                >
                  ‹ 上一张
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIndex((selectedIndex + 1) % sorted.length)}
                  aria-label="下一张图片"
                >
                  下一张 ›
                </button>
              </>
            )}
            <button type="button" onClick={() => dialog.current?.close()} aria-label="关闭图片">
              关闭 ×
            </button>
          </div>
        </header>
        {selected && (
          <>
            <div className={s.imageStage}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img key={selected.id} src={src(selected)} alt={title(selected)} />
            </div>
            <footer>
              <span>
                {selected.imageWidth && selected.imageHeight
                  ? `${selected.imageWidth} × ${selected.imageHeight}`
                  : "原始图片"}
              </span>
              {sourceUrl(selected.url) && (
                <a href={selected.url} target="_blank" rel="noopener noreferrer">
                  查看来源报道 ↗
                </a>
              )}
              <a href={src(selected)} target="_blank" rel="noopener noreferrer">
                打开原尺寸图片 ↗
              </a>
            </footer>
          </>
        )}
      </dialog>
    </section>
  );
}

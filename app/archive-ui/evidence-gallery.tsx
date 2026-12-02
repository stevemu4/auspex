"use client";
import { useRef, useState, useId } from "react";
import type { Evidence } from "../../lib/archive/domain";
import { sourceUrl } from "../../lib/archive/activity-view";
import s from "./evidence-gallery.module.css";

export function EvidenceGallery({ caseId, images }: { caseId: string; images: Evidence[] }) {
  const [selected, setSelected] = useState<Evidence | null>(null),
    [failed, setFailed] = useState<string[]>([]);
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
        {sorted.map((e) => (
          <figure key={e.id}>
            <button
              className={s.thumbnail}
              onClick={() => {
                setSelected(e);
                dialog.current?.showModal();
              }}
              aria-label={`放大图片：${title(e)}`}
            >
              {failed.includes(e.id) ? (
                <span className={s.failed}>图片加载失败，点击重试查看</span>
              ) : (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${src(e)}?thumbnail=1`}
                    alt={title(e)}
                    loading="lazy"
                    decoding="async"
                    onError={() => setFailed((ids) => [...ids, e.id])}
                  />
                </>
              )}
              <span className={s.zoom}>放大 ↗</span>
            </button>
            <figcaption>
              {e.imageGroup && <small>{e.imageGroup}</small>}
              <strong>{title(e)}</strong>
              {e.imageReview === "machine" && <span>DS 初筛 · 图注待人工复核</span>}
              {sourceUrl(e.url) && (
                <a href={e.url} target="_blank" rel="noopener noreferrer">
                  来源报道 ↗
                </a>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
      <dialog
        ref={dialog}
        className={s.dialog}
        aria-labelledby={heading}
        onClose={() => setSelected(null)}
      >
        <header>
          <strong id={heading}>{selected ? title(selected) : "活动图片"}</strong>
          <button onClick={() => dialog.current?.close()} aria-label="关闭图片">
            关闭 ×
          </button>
        </header>
        {selected && (
          <>
            <div className={s.imageStage}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(selected)} alt={title(selected)} />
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

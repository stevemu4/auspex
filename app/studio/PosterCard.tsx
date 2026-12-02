import { useEffect, useRef } from "react";
import { Download, Maximize2, X } from "lucide-react";
import PosterArt, { downloadPoster, paletteNames, shapeNames } from "./PosterArt";
import type { Poster } from "./preview";

/** What changed since the previous version, in the words a reviewer would use. */
function changes(poster: Poster, prev?: Poster) {
  if (!prev) return [];
  const list: string[] = [];
  if (prev.title !== poster.title) list.push("标题 → " + poster.title);
  if (prev.palette !== poster.palette)
    list.push(paletteNames[prev.palette] + " → " + paletteNames[poster.palette]);
  if (prev.shape !== poster.shape)
    list.push(shapeNames[prev.shape] + " → " + shapeNames[poster.shape]);
  if (prev.scale !== poster.scale) list.push(poster.scale > prev.scale ? "杯子放大" : "杯子缩小");
  if (prev.space !== poster.space) list.push(poster.space ? "顶部留白" : "去掉留白");
  return list;
}

export function PosterCard({
  poster,
  prev,
  version,
  onZoom,
}: {
  poster: Poster;
  prev?: Poster;
  version: number;
  onZoom: () => void;
}) {
  const diff = changes(poster, prev);
  return (
    <figure className="studio-poster" data-shape={poster.shape}>
      <button
        type="button"
        className="studio-poster-stage"
        onClick={onZoom}
        aria-label={"放大查看《" + poster.title + "》"}
      >
        <PosterArt poster={poster} />
        <span className="studio-poster-zoom" aria-hidden>
          <Maximize2 size={14} />
        </span>
      </button>
      <figcaption>
        <div className="studio-poster-meta">
          <b>《{poster.title}》</b>
          <span>
            第 {version} 版 · {shapeNames[poster.shape]} · {paletteNames[poster.palette]}
          </span>
          {diff.length > 0 && (
            <ul className="studio-diff" aria-label="本版改动">
              {diff.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="studio-poster-actions">
          <button type="button" onClick={onZoom}>
            <Maximize2 size={14} />
            大图
          </button>
          <button type="button" onClick={() => downloadPoster(poster)}>
            <Download size={14} />
            下载 PNG
          </button>
        </div>
      </figcaption>
    </figure>
  );
}

export function PosterLightbox({
  poster,
  version,
  onClose,
}: {
  poster: Poster | null;
  version: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (poster && !d.open) d.showModal();
    if (!poster && d.open) d.close();
  }, [poster]);
  return (
    <dialog
      ref={ref}
      className="studio-lightbox"
      aria-label="海报大图"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {poster && (
        <div className="studio-lightbox-body">
          <div className="studio-lightbox-bar">
            <b>《{poster.title}》</b>
            <span>
              第 {version} 版 · {shapeNames[poster.shape]} · {paletteNames[poster.palette]}
            </span>
            <button type="button" onClick={() => downloadPoster(poster)}>
              <Download size={14} />
              下载 PNG
            </button>
            <button
              type="button"
              className="studio-icon-btn"
              aria-label="关闭"
              onClick={onClose}
              autoFocus
            >
              <X size={18} />
            </button>
          </div>
          <div className="studio-lightbox-art" data-shape={poster.shape}>
            <PosterArt poster={poster} />
          </div>
        </div>
      )}
    </dialog>
  );
}

import { useLayoutEffect, useRef } from "react";
import type { Poster } from "./preview";
const swatches = {
  lime: ["#dcec79", "#236340", "#b6cf45", "#f0f6af"],
  pink: ["#ffd3d9", "#753b50", "#ed8ca7", "#ffecdf"],
  blue: ["#c4e7fb", "#254e71", "#89bdd9", "#e5f6ff"],
  orange: ["#ffda9a", "#834b28", "#f7a445", "#fff0bf"],
};
export const paletteNames: Record<Poster["palette"], string> = {
  lime: "青柠绿",
  pink: "蜜桃粉",
  blue: "天空蓝",
  orange: "暖橙",
};
export const shapeNames: Record<Poster["shape"], string> = {
  portrait: "竖版",
  landscape: "横版",
  square: "方图",
};
export function posterSize(p: Pick<Poster, "shape">) {
  return {
    w: p.shape === "landscape" ? 1040 : 760,
    h: p.shape === "portrait" ? 940 : p.shape === "square" ? 760 : 660,
  };
}
/** Draws at `density` × the layout size so previews stay sharp on retina screens and exports. */
function paint(canvas: HTMLCanvasElement, p: Poster, density = 2) {
  const { w, h } = posterSize(p);
  canvas.width = w * density;
  canvas.height = h * density;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(density, 0, 0, density, 0, 0);
  const [paper, ink, peel, flesh] = swatches[p.palette];
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  function circle(x: number, y: number, r: number, color: string) {
    ctx!.beginPath();
    ctx!.arc(x, y, r, 0, Math.PI * 2);
    ctx!.fillStyle = color;
    ctx!.fill();
  }
  function citrus(x: number, y: number, r: number, angle: number) {
    ctx!.save();
    ctx!.translate(x, y);
    ctx!.rotate(angle);
    ctx!.scale(1, 0.88);
    circle(0, 0, r, ink);
    circle(0, 0, r * 0.96, peel);
    circle(0, 0, r * 0.88, flesh);
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI * i) / 5;
      ctx!.beginPath();
      ctx!.moveTo(6 * Math.cos(a + 0.27), 6 * Math.sin(a + 0.27));
      ctx!.arc(0, 0, r * 0.8, a + 0.024, a + 0.59);
      ctx!.closePath();
      ctx!.fillStyle = peel;
      ctx!.fill();
      for (let j = 1; j <= 5; j++) {
        const t = a + 0.105 * j;
        ctx!.beginPath();
        ctx!.moveTo(0.23 * r * Math.cos(t), 0.23 * r * Math.sin(t));
        ctx!.lineTo(0.74 * r * Math.cos(t), 0.74 * r * Math.sin(t));
        ctx!.strokeStyle = flesh;
        ctx!.lineWidth = 1.6;
        ctx!.stroke();
      }
    }
    ctx!.restore();
  }
  // Two offset printing fields give each aspect ratio a foreground and a horizon.
  ctx.fillStyle = peel;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.85);
  ctx.lineTo(w, h * 0.61);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.fill();
  citrus(w * 0.93, h * 0.77, w * 0.21, -0.37);
  const cupX = w * 0.53,
    cupY = h * (p.space ? 0.74 : 0.65);
  const size = Math.min(w * 0.00128, h * 0.00112) * p.scale;
  ctx.save();
  ctx.translate(cupX, cupY);
  ctx.scale(size, size);
  ctx.rotate(0.125);
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.15;
  ctx.beginPath();
  ctx.ellipse(40, 164, 170, 24, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  ctx.fillRect(54, -266, 14, 180);
  const cup = new Path2D();
  cup.moveTo(-111, -138);
  cup.lineTo(109, -138);
  cup.lineTo(78, 141);
  cup.quadraticCurveTo(0, 173, -76, 141);
  cup.closePath();
  ctx.fillStyle = "#fffbd8";
  ctx.fill(cup);
  ctx.save();
  ctx.clip(cup);
  const drink = ctx.createLinearGradient(0, -100, 25, 160);
  drink.addColorStop(0, flesh);
  drink.addColorStop(0.58, peel);
  drink.addColorStop(1, paper);
  ctx.fillStyle = drink;
  ctx.fillRect(-118, -112, 236, 282);
  for (const [x, y] of [
    [-64, -97],
    [7, -91],
    [-39, -52],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.27);
    ctx.fillStyle = "#ffffff80";
    ctx.beginPath();
    ctx.roundRect(0, 0, 45, 36, 8);
    ctx.fill();
    ctx.restore();
  }
  citrus(91, 56, 60, 0.64);
  ctx.fillStyle = "#ffffff65";
  ctx.fillRect(-88, -121, 8, 267);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.stroke(cup);
  ctx.fillStyle = flesh;
  ctx.beginPath();
  ctx.roundRect(-118, -145, 236, 16, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.font = "900 32px Helvetica Neue, sans-serif";
  ctx.fillText("AUSPEX", -5, 24);
  ctx.restore();
  citrus(w * 0.2, h * 0.82, w * 0.13, 0.24);
  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  const left = w * 0.067;
  ctx.font = "bold 18px Helvetica Neue, sans-serif";
  ctx.fillText("AUSPEX", left, h * 0.059);
  ctx.fillRect(left, h * 0.076, w - 2 * left, 1.4);
  const top = p.space ? h * 0.2 : h * 0.155;
  // Cap the title by height too, so landscape titles don't run into the subtitle.
  const titleSize = Math.round(
    Math.min(w * 0.11, h * 0.12, (w * 0.87) / Math.max(1, p.title.length)),
  );
  ctx.font = "800 " + titleSize + "px PingFang SC, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(p.title, left, top, w * 0.87);
  ctx.font = "600 20px PingFang SC, sans-serif";
  ctx.fillText(p.fruit + "  /  上新概念", left, top + Math.max(h * 0.084, titleSize * 0.62 + 24));
  ctx.fillRect(left, h * 0.93, w - 2 * left, 1.4);
  ctx.font = "600 15px Helvetica Neue, sans-serif";
  ctx.fillText("AUSPEX  /  CREATIVE STUDIO", left, h * 0.958);
}
/** Paints off-screen, so a download works from any button without a canvas ref. */
export function downloadPoster(poster: Poster) {
  const canvas = document.createElement("canvas");
  paint(canvas, poster);
  const a = document.createElement("a");
  a.download = poster.title + ".png";
  a.href = canvas.toDataURL("image/png");
  a.click();
}
export default function PosterArt({
  poster,
  onDownload,
}: {
  poster: Poster;
  onDownload?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (ref.current) paint(ref.current, poster);
  }, [poster]);
  const { w, h } = posterSize(poster);
  return (
    <div className="studio-art">
      <canvas
        ref={ref}
        width={w * 2}
        height={h * 2}
        style={{ aspectRatio: w + " / " + h }}
        role="img"
        aria-label={poster.fruit + "饮品概念海报：" + poster.title}
      />
      {onDownload && (
        <button type="button" onClick={() => downloadPoster(poster)}>
          下载 PNG
        </button>
      )}
    </div>
  );
}

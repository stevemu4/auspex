/** Product palette, not official brand identity. Stable across cabinet and calendar. */
const brandPalette: Record<string, string> = {
  爷爷不泡茶: "#eea45f",
  喜茶: "#a390e3",
  茶百道: "#65adeb",
  古茗: "#62bea0",
  茉莉奶白: "#e496ba",
  柠季: "#b3cc59",
  林里: "#58becd",
  书亦烧仙草: "#dc5c58",
  瑞幸咖啡: "#7094f7",
};
export function brandColor(name: string): string {
  const key = name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  for (const [brand, color] of Object.entries(brandPalette)) {
    if (key === brand || (brand === "林里" && (key.startsWith("林里") || key.startsWith("linlee"))))
      return color;
  }
  let hash = 2166136261;
  for (const c of key) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  return `hsl(${hash % 360} 58% ${62 + (hash % 9)}%)`;
}

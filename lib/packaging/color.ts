// Matches palette() in packaging_ai.py (9 HSV bins):
// [0:pink, 1:red, 2:orange, 3:yellow, 4:green, 5:blue, 6:purple, 7:black, 8:white]
// A background can dominate a photo, so use color as a bounded bonus and never as an exclusion criterion.
const colors = [
  /粉色|粉红|粉系|樱花粉|浅粉|淡粉|桃粉|玫粉|草莓粉/,
  /(?<!粉)红色|红绿|绿红|红白|红黑|大红|正红|酒红|朱红|朱砂红/,
  /橙色|橘色|橙黄|橙红|茶棕|棕色|牛皮纸|大地色|美拉德|陶土/,
  /黄色|金黄|明黄|橙黄|奶黄|淡黄|烫金|金色|香槟金/,
  /绿色|绿系|红绿|绿红|蓝绿|绿白|墨绿|薄荷绿|草绿|天青|青瓷|斑斓绿|莫兰迪绿/,
  /蓝色|蓝系|蓝绿|蓝白|天蓝|浅蓝|深蓝|海蓝|星空蓝|克莱因蓝/,
  /紫色|紫系|淡紫|蓝紫|浅紫|深紫/,
  /黑色|黑白|白黑|红黑|纯黑|炭黑/,
  /白色|黑白|白黑|红白|蓝白|绿白|纯白|奶油|米白|奶白/,
];

export type ColorSwatch = {
  id: string;
  label: string;
  hex: string;
  bin: number;
  minShare: number;
};

export const COLOR_SWATCHES: ColorSwatch[] = [
  { id: "pink", label: "樱花粉", hex: "#E57A93", bin: 0, minShare: 110 },
  { id: "red", label: "朱砂红", hex: "#B52B27", bin: 1, minShare: 110 },
  { id: "brown", label: "茶棕/牛皮", hex: "#9E6F47", bin: 2, minShare: 110 },
  { id: "yellow", label: "柠黄/烫金", hex: "#D9A441", bin: 3, minShare: 100 },
  { id: "green", label: "青瓷/茶绿", hex: "#3D7A5E", bin: 4, minShare: 110 },
  { id: "blue", label: "深海/天蓝", hex: "#28538A", bin: 5, minShare: 110 },
  { id: "purple", label: "雾紫", hex: "#765898", bin: 6, minShare: 90 },
  { id: "black", label: "墨黑", hex: "#23272D", bin: 7, minShare: 110 },
  { id: "cream", label: "奶油/素白", hex: "#EAE4D7", bin: 8, minShare: 170 },
];

export function colorBonus(query: string, palette: number[]) {
  const weights = colors.flatMap((re, i) =>
    re.test(query) ? [Math.sqrt(Math.min(1, (palette[i] ?? 0) / 180))] : [],
  );
  if (!weights.length) return 0;
  return 0.075 * Math.min(...weights);
}

/** Calibrated gentle rerank bonus (<= 0.032) so background color never overrides CLIP semantics or trips cutoff windows. */
export function calibratedColorBonus(query: string, palette: number[]) {
  const weights = colors.flatMap((re, i) =>
    re.test(query) ? [Math.sqrt(Math.min(1, (palette[i] ?? 0) / 220))] : [],
  );
  if (!weights.length) return 0;
  return 0.032 * Math.min(...weights);
}

export function dominantColors(palette?: number[]): ColorSwatch[] {
  if (!palette || palette.length < 9) return [];
  return COLOR_SWATCHES.map((swatch) => ({ swatch, share: palette[swatch.bin] ?? 0 }))
    .filter(({ swatch, share }) => share >= swatch.minShare)
    .sort((a, b) => b.share - a.share)
    .slice(0, 2)
    .map(({ swatch }) => swatch);
}

export function matchesColorSwatch(palette: number[] | undefined, swatchId: string): boolean {
  if (!swatchId) return true;
  const swatch = COLOR_SWATCHES.find((c) => c.id === swatchId);
  if (!swatch || !palette || palette.length < 9) return false;
  return (palette[swatch.bin] ?? 0) >= swatch.minShare;
}

export function paletteSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    // Attenuate neutral white/black background bins slightly so chromatic identity leads
    const w = i === 8 ? 0.45 : i === 7 ? 0.7 : 1;
    const va = (a[i] ?? 0) * w;
    const vb = (b[i] ?? 0) * w;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

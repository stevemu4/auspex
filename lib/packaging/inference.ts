import { execFile } from "node:child_process";

import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import sharp from "sharp";
import { indexFingerprint, indexSchema } from "./fingerprint.ts";
import { activeMerchData } from "../merch/catalog";
import { previewEnabled } from "../archive/store";
import { calibratedColorBonus, paletteSimilarity } from "./color.ts";
import type { Rating } from "./library";

function packagingHome() {
  const envHome = process.env.AUSPEX_PACKAGING_HOME;
  if (envHome && isAbsolute(envHome)) return envHome;
  if (previewEnabled()) {
    const demo = join(process.cwd(), ".archive-preview", "packaging-ai");
    if (existsSync(join(demo, "index.json"))) return demo;
  }
  return undefined;
}

const hashes = new WeakMap<object, string>();
function currentFingerprint() {
  const data = activeMerchData();
  const key = hashes.get(data) ?? indexFingerprint(data.catalog.rows, data.pictures);
  hashes.set(data, key);
  return key;
}

/** Compact typed-array representation cuts V8 heap usage by ~4-8x under 430 MB Web budget. */
export type Feature = Rating & { vector: Int16Array; palette: number[] };
export type Index = Map<string, Feature>;

let cached: { mtime: number; path: string; fingerprint: string; index: Index } | undefined;

export async function visualIndex(): Promise<Index | null> {
  const home = packagingHome();
  if (!home || !isAbsolute(home)) return null;
  const path = join(home, "index.json");
  const fp = currentFingerprint();
  try {
    const info = await stat(path);
    if (cached?.mtime === info.mtimeMs && cached.path === path && cached.fingerprint === fp)
      return cached.index;
    if (info.size > 64 * 1024 * 1024) return null;
    const data = JSON.parse(await readFile(path, "utf8"));
    if (data.model !== indexSchema || data.fingerprint !== fp) return null;
    const index: Index = new Map();
    for (const [id, p] of Object.entries(
      data.entries as Record<
        string,
        {
          palette: number[];
          vector: number[];
          visual: number[];
          style: string;
          secondaryStyle?: string;
        }
      >,
    )) {
      if (
        !Array.isArray(p.palette) ||
        p.palette.length !== 9 ||
        !p.palette.every((v) => Number.isSafeInteger(v) && v >= 0 && v <= 1000) ||
        !Array.isArray(p.vector) ||
        p.vector.length !== 512 ||
        !p.vector.every((v) => Number.isSafeInteger(v) && Math.abs(v) <= 10000) ||
        !Array.isArray(p.visual) ||
        p.visual.length !== 3 ||
        !p.visual.every((v) => Number.isInteger(v) && v >= 0 && v <= 100) ||
        typeof p.style !== "string" ||
        p.style.length > 24
      )
        return null;
      index.set(id, {
        visual: p.visual,
        style: p.style,
        secondaryStyle: typeof p.secondaryStyle === "string" ? p.secondaryStyle : undefined,
        palette: p.palette,
        vector: Int16Array.from(p.vector),
      });
    }
    if (!index.size) return null;
    cached = { mtime: info.mtimeMs, path, fingerprint: fp, index };
    return index;
  } catch {
    return null;
  }
}

// Share the service limit with Next. Ignore reclaimable file cache and reserve
// enough room for the text encoder plus concurrent requests.
async function hasCapacity() {
  if (process.platform !== "linux") return true;
  try {
    const group = (await readFile("/proc/self/cgroup", "utf8")).match(/^0::(.*)$/m)?.[1];
    if (!group || group.includes("..")) return true;
    const root = join("/sys/fs/cgroup", group);
    const [max, current, stats] = await Promise.all(
      ["memory.max", "memory.current", "memory.stat"].map((f) => readFile(join(root, f), "utf8")),
    );
    const inactive = Number(stats.match(/^inactive_file (\d+)$/m)?.[1] || 0);
    return (
      !Number.isFinite(Number(max)) || Number(max) - Number(current) + inactive >= 240 * 1024 * 1024
    );
  } catch {
    return true;
  }
}

// LRU query-vector cache + bounded FIFO queue (max 4 waiting) eliminates cold-start thrashing & instant 503s.
const QUERY_CACHE_LIMIT = 128;
const queryCache = new Map<string, number[]>();
const MAX_WAITERS = 4;
let activeInference = false;
const waiters: Array<() => void> = [];

async function acquireSlot() {
  if (!activeInference) {
    activeInference = true;
    return;
  }
  if (waiters.length >= MAX_WAITERS) throw Error("IMAGE_DISABLED");
  await new Promise<void>((resolve) => waiters.push(resolve));
}

function releaseSlot() {
  const next = waiters.shift();
  if (next) next();
  else activeInference = false;
}

export async function queryVector(q: string) {
  const trimmed = q.trim();
  const home = packagingHome();
  if (!home || !trimmed || trimmed.length > 160) throw Error("IMAGE_DISABLED");
  const hit = queryCache.get(trimmed);
  if (hit) {
    queryCache.delete(trimmed);
    queryCache.set(trimmed, hit);
    return hit;
  }
  const scriptPath = join(home, "packaging_ai.py");
  if (!existsSync(scriptPath)) throw Error("IMAGE_DISABLED");
  await acquireSlot();
  try {
    if (!(await hasCapacity())) throw Error("IMAGE_DISABLED");
    const vector = await new Promise<number[]>((resolve, reject) => {
      const child = execFile(
        process.env.AUSPEX_PACKAGING_PYTHON || "python3",
        [scriptPath, "query"],
        {
          timeout: 12000,
          maxBuffer: 64000,
          env: {
            PATH: process.env.PATH,
            NODE_ENV: process.env.NODE_ENV,
            PYTHONNOUSERSITE: "1",
            OPENBLAS_NUM_THREADS: "1",
            TOKENIZERS_PARALLELISM: "false",
            PYTHONUTF8: "1",
          },
        },
        (err, out) => {
          try {
            if (err) throw err;
            const parsed: unknown = JSON.parse(out);
            if (!Array.isArray(parsed) || parsed.length !== 512 || !parsed.every(Number.isFinite))
              throw Error();
            resolve(parsed);
          } catch {
            reject(Error("IMAGE_DISABLED"));
          }
        },
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(trimmed);
    });
    if (queryCache.size >= QUERY_CACHE_LIMIT) {
      queryCache.delete(queryCache.keys().next().value!);
    }
    queryCache.set(trimmed, vector);
    return vector;
  } finally {
    releaseSlot();
  }
}

export function similarities(index: Index, allowed: Set<string>, vector: number[], query = "") {
  return Array.from(allowed)
    .flatMap((id) => {
      const feature = index.get(id);
      if (!feature) return [];
      let dot = 0;
      const fv = feature.vector;
      for (let i = 0; i < 512; i++) dot += fv[i] * vector[i];
      const base = dot / 10000;
      const bonus = calibratedColorBonus(query, feature.palette);
      return [{ id, value: Math.round((base + bonus) * 10000) / 10000 }];
    })
    .sort((a, b) => b.value - a.value);
}

/** Extract foreground-weighted 9-bin HSV palette from any uploaded PNG/JPG/WebP buffer via Sharp (no Python needed). */
export async function extractPaletteFromImage(buffer: Buffer): Promise<number[]> {
  const input = sharp(buffer, { limitInputPixels: 16_000_000, failOn: "error" });
  const meta = await input.metadata();
  if (!["png", "jpeg", "webp"].includes(meta.format ?? "") || (meta.pages ?? 1) > 1)
    throw Error("INVALID_FIELDS");
  const { data, info } = await input
    .rotate()
    .resize(96, 96, { fit: "inside" })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const bins = new Float64Array(9);
  let totalWeight = 0;
  for (let y = 0; y < h; y++) {
    const ny = (y / Math.max(1, h - 1)) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const nx = (x / Math.max(1, w - 1)) * 2 - 1;
      // Foreground-weighted Gaussian-like focus: center 1.0, outer studio border 0.25
      const r2 = nx * nx + ny * ny;
      const weight = r2 > 1.1 ? 0.25 : 1.0 - r2 * 0.35;
      const idx = (y * w + x) * 3;
      const r = data[idx] / 255;
      const g = data[idx + 1] / 255;
      const b = data[idx + 2] / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      let hue = 0;
      if (d > 1e-6) {
        if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        else if (max === g) hue = ((b - r) / d + 2) * 60;
        else hue = ((r - g) / d + 4) * 60;
      }
      const s = max === 0 ? 0 : (d / max) * 255;
      const v = max * 255;
      totalWeight += weight;
      const vivid = s >= 42 && v >= 65;
      const isPink =
        ((hue >= 305 || hue < 12) && v >= 165 && s >= 26 && s <= 180) ||
        (hue >= 315 && hue < 345 && vivid);
      if (isPink) bins[0] += weight;
      else if (vivid && (hue >= 345 || hue < 13)) bins[1] += weight;
      else if (vivid && hue >= 13 && hue < 40) bins[2] += weight;
      else if (vivid && hue >= 40 && hue < 68) bins[3] += weight;
      else if (vivid && hue >= 68 && hue < 175) bins[4] += weight;
      else if (vivid && hue >= 175 && hue < 255) bins[5] += weight;
      else if (vivid && hue >= 255 && hue < 315) bins[6] += weight;
      else if (v < 52) bins[7] += weight;
      else if (v > 222 && s < 26) bins[8] += weight;
    }
  }
  const denom = totalWeight || 1;
  return Array.from(bins, (v) => Math.min(1000, Math.round((v / denom) * 1000)));
}

export function similaritiesByPalette(index: Index, allowed: Set<string>, queryPalette: number[]) {
  return Array.from(allowed)
    .flatMap((id) => {
      const feature = index.get(id);
      if (!feature) return [];
      const sim = paletteSimilarity(queryPalette, feature.palette);
      return [{ id, value: Math.round(sim * 10000) / 10000 }];
    })
    .sort((a, b) => b.value - a.value);
}

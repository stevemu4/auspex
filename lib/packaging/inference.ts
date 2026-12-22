import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import photos from "../merch/photos.json";
import type { MerchPicture } from "../../app/merch/viewer";
import { colorBonus } from "./color.ts";
import type { Rating } from "./library";

const home = process.env.AUSPEX_PACKAGING_HOME;
const fingerprint = createHash("sha256")
  .update(
    JSON.stringify((photos as MerchPicture[]).map((p) => [p.id, p.caseId, p.brand, p.itemNames])),
  )
  .digest("hex");
type Feature = Rating & { vector: number[]; palette: number[] };
type Index = Map<string, Feature>;
let cached: { mtime: number; path: string; index: Index } | undefined;
export async function visualIndex(): Promise<Index | null> {
  if (!home || !isAbsolute(home)) return null;
  const path = join(home, "index.json");
  try {
    const info = await stat(path);
    if (cached?.mtime === info.mtimeMs && cached.path === path) return cached.index;
    if (info.size > 64 * 1024 * 1024) return null;
    const data = JSON.parse(await readFile(path, "utf8"));
    if (
      data.model !== "chinese-clip-vit-base-patch16-f2690486-q8-v2" ||
      data.fingerprint !== fingerprint
    )
      return null;
    const index: Index = new Map();
    for (const [id, p] of Object.entries(data.entries as Record<string, Feature>)) {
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
      index.set(id, p);
    }
    if (!index.size) return null;
    cached = { mtime: info.mtimeMs, path, index };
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
let running = false;
export async function queryVector(q: string) {
  if (!home || !q.trim() || q.length > 160 || running) throw Error("IMAGE_DISABLED");
  running = true;
  try {
    if (!(await hasCapacity())) throw Error("IMAGE_DISABLED");
    return await new Promise<number[]>((resolve, reject) => {
      const child = execFile(
        process.env.AUSPEX_PACKAGING_PYTHON || "python3",
        [join(home, "packaging_ai.py"), "query"],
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
            const vector: unknown = JSON.parse(out);
            if (!Array.isArray(vector) || vector.length !== 512 || !vector.every(Number.isFinite))
              throw Error();
            resolve(vector);
          } catch {
            reject(Error("IMAGE_DISABLED"));
          }
        },
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(q);
    });
  } finally {
    running = false;
  }
}
export function similarities(index: Index, allowed: Set<string>, vector: number[], query = "") {
  return Array.from(allowed)
    .flatMap((id) => {
      const feature = index.get(id);
      if (!feature) return [];
      const value = feature.vector.reduce((sum, n, i) => sum + n * vector[i], 0) / 10000;
      return [
        { id, value: Math.round((value + colorBonus(query, feature.palette)) * 10000) / 10000 },
      ];
    })
    .sort((a, b) => b.value - a.value);
}

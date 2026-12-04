import { counted } from "./telemetry.ts";
import { getStore } from "@edgeone/pages-blob";
import { getStore as companyStore } from "../../shared/company-blob.ts";
import { mkdir, readFile, writeFile, readdir, rename, link, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import type { ObjectStore } from "./repository.ts";
import { CloudbaseObjectStore, cloudbaseConfig } from "./cloudbase-store.ts";
import { maintenanceStore } from "./maintenance.ts";
export function previewEnabled() {
  return process.env.NODE_ENV === "development" && process.env.AUSPEX_LOCAL_PREVIEW === "1";
}
export class FileObjectStore implements ObjectStore {
  base: string;
  get cacheNamespace() {
    return `file:${this.base}`;
  }
  constructor(base: string) {
    this.base = resolve(base);
  }
  path(key: string) {
    const path = resolve(this.base, key);
    if (!path.startsWith(this.base + "/")) throw new Error("INVALID_KEY");
    return path;
  }
  async get<T>(key: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(this.path(key), "utf8")) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  async put(key: string, value: unknown, onlyIfNew = false) {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    const temp = path + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
      // Publish complete JSON atomically; link keeps onlyIfNew compare-and-swap.
      if (onlyIfNew) await link(temp, path);
      else await rename(temp, path);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }
  async list(prefix: string) {
    const walk = async (dir: string): Promise<string[]> => {
      try {
        const entries = await readdir(dir, { withFileTypes: true });
        return (
          await Promise.all(
            entries.map((e) => (e.isDirectory() ? walk(dir + "/" + e.name) : [dir + "/" + e.name])),
          )
        ).flat();
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw e;
      }
    };
    // Walk only the requested subtree, not every image/cache in the archive.
    const start = prefix.endsWith("/") ? this.path(prefix) : dirname(this.path(prefix));
    return (await walk(start))
      .map((p) => p.slice(this.base.length + 1))
      .filter((k) => k.startsWith(prefix) && !k.endsWith(".tmp"));
  }
  async binaryGet(key: string) {
    try {
      const b = await readFile(this.path(key));
      return Uint8Array.from(b).buffer;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
  async binaryPut(key: string, value: ArrayBuffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    const temp = p + "." + randomUUID() + ".tmp";
    try {
      await writeFile(temp, new Uint8Array(value), { mode: 0o600 });
      await rename(temp, p);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }
}
export function baseArchiveStore(): ObjectStore {
  if (previewEnabled()) return new FileObjectStore(resolve(process.cwd(), ".archive-preview"));
  const store =
    process.env.AUSPEX_DATABASE_BACKEND === "company-postgres"
      ? companyStore("auspex-data")
      : getStore("auspex-data");
  return {
    cacheNamespace: "blob:auspex-data",
    get: <T>(key: string) =>
      counted(
        "blob",
        "get",
        key,
        async () => (await store.get(key, { type: "json", consistency: "strong" })) as T | null,
      ),
    put: (key, value, onlyIfNew) =>
      counted("blob", "put", key, async () => {
        await store.setJSON(key, value, { onlyIfNew, cacheControl: "private, no-store" });
      }),
    list: (key) =>
      counted("blob", "list", key, async () =>
        (await store.list({ prefix: key, consistency: "strong" })).blobs.map((b) => b.key),
      ),
    binaryGet: (key) =>
      counted("blob", "binaryGet", key, () =>
        store.get(key, { type: "arrayBuffer", consistency: "strong" }),
      ),
    binaryPut: (key, value) =>
      counted("blob", "binaryPut", key, async () => {
        await store.set(key, value, { cacheControl: "private, no-store" });
      }),
  };
}
export function archiveStore(): ObjectStore {
  const config = cloudbaseConfig();
  const base = baseArchiveStore();
  return maintenanceStore(config ? new CloudbaseObjectStore(base, config) : base);
}

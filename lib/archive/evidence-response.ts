import { assertSupportedRaster } from "./raster.ts";
import { createHash } from "node:crypto";
import type { BlobCaseRepository, ObjectStore } from "./repository.ts";

type Thumbnail = { bytes: Uint8Array; etag: string; expires: number };
const thumbnails = new Map<string, Thumbnail>();
const pending = new Map<string, Promise<Thumbnail | null>>();
const anonymousScopes = new WeakMap<ObjectStore, number>();
let scopeId = 0,
  cacheBytes = 0,
  active = 0;
const waiting: Array<() => void> = [];
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_ITEMS = 256;

function namespace(store: ObjectStore) {
  if (store.cacheNamespace) return store.cacheNamespace;
  if (!anonymousScopes.has(store)) anonymousScopes.set(store, ++scopeId);
  return `object:${anonymousScopes.get(store)}`;
}
function remove(key: string) {
  const value = thumbnails.get(key);
  if (value) cacheBytes -= value.bytes.byteLength;
  thumbnails.delete(key);
}
function cached(key: string) {
  const value = thumbnails.get(key);
  if (!value) return null;
  if (value.expires <= Date.now()) {
    remove(key);
    return null;
  }
  thumbnails.delete(key);
  thumbnails.set(key, value);
  return value;
}
async function limited<T>(task: () => Promise<T>): Promise<T> {
  // Reserve the released slot for the next waiter; at most two sharp jobs load
  // full originals concurrently, including when multiple browsers request them.
  if (active >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
async function thumbnail(key: string, load: () => Promise<ArrayBuffer | null>, store: ObjectStore) {
  const hit = cached(key);
  if (hit) return hit;
  const inflight = pending.get(key);
  if (inflight) return inflight;
  const task = limited(async () => {
    const persistentKey =
      "archive-thumbnails-v2/" + createHash("sha256").update(key).digest("hex") + ".webp";
    const persisted = await store.binaryGet(persistentKey).catch(() => null);
    if (persisted && persisted.byteLength <= 15 * 1024 * 1024) {
      try {
        assertSupportedRaster(new Uint8Array(persisted));
        return {
          bytes: new Uint8Array(persisted),
          etag: `"thumb-v2-${createHash("sha256").update(new Uint8Array(persisted)).digest("hex")}"`,
          expires: Date.now() + 15 * 60_000,
        };
      } catch {
        /* Regenerate a corrupt derived object from its protected original. */
      }
    }
    const original = await load();
    if (!original) throw new Error("NOT_FOUND");
    // Keep unusually large/unsupported originals available through the original
    // route rather than allowing thumbnail decoding to exhaust the worker.
    if (original.byteLength > 15 * 1024 * 1024) return null;
    let bytes: Uint8Array;
    try {
      assertSupportedRaster(new Uint8Array(original));
      const sharp = (await import("sharp")).default;
      bytes = Uint8Array.from(
        await sharp(Buffer.from(original), { limitInputPixels: 50_000_000 })
          .rotate()
          .resize({ width: 800, height: 1000, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer(),
      );
    } catch {
      return null;
    }
    // A small original need not be made bigger for a thumbnail.
    if (bytes.byteLength >= original.byteLength) return null;
    await store.binaryPut(persistentKey, Uint8Array.from(bytes).buffer).catch(() => {});
    const value = {
      bytes,
      etag: `"thumb-v2-${createHash("sha256").update(bytes).digest("hex")}"`,
      expires: Date.now() + 15 * 60_000,
    };
    while (
      thumbnails.size &&
      (cacheBytes + bytes.byteLength > MAX_CACHE_BYTES || thumbnails.size >= MAX_ITEMS)
    )
      remove(thumbnails.keys().next().value!);
    thumbnails.set(key, value);
    cacheBytes += bytes.byteLength;
    return value;
  });
  pending.set(key, task);
  try {
    return await task;
  } finally {
    pending.delete(key);
  }
}

/** The caller must establish the current session; repo.get enforces case visibility
 * before consulting derived caches or answering conditional requests. */
export async function evidenceResponse(
  request: Request,
  repo: BlobCaseRepository,
  caseId: string,
  evidenceId: string,
) {
  const metadata = await repo.evidence(caseId, evidenceId);
  if (!metadata?.evidence.blobKey) throw new Error("NOT_FOUND");
  const { evidence, version } = metadata;
  const originalHeaders = {
    "Content-Type": evidence.contentType || "image/webp",
    "Cache-Control": "private, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    Vary: "Cookie",
  };
  if (new URL(request.url).searchParams.get("thumbnail") === "1") {
    const key = JSON.stringify([
      namespace(repo.store),
      repo.root,
      caseId,
      evidence.sha256 || version,
      evidence.id,
      evidence.blobKey,
      evidence.sha256,
      "800x1000-webp82-v1",
    ]);
    const image = await thumbnail(key, () => repo.store.binaryGet(evidence.blobKey!), repo.store);
    if (image) {
      const headers = {
        ...originalHeaders,
        "Content-Type": "image/webp",
        // Browsers may retain the bytes but must revalidate authorization every
        // time. Shared/public caches must never retain these private images.
        "Cache-Control": "private, no-cache, must-revalidate",
        ETag: image.etag,
      };
      const candidates = (request.headers.get("if-none-match") || "")
        .split(",")
        .map((v) => v.trim().replace(/^W\//, ""));
      if (candidates.includes(image.etag) || candidates.includes("*"))
        return new Response(null, { status: 304, headers });
      return new Response(Uint8Array.from(image.bytes).buffer, { headers });
    }
  }
  const etag = evidence.sha256
    ? `"original-${createHash("sha256")
        .update(JSON.stringify([evidence.blobKey, evidence.sha256, version]))
        .digest("hex")}"`
    : undefined;
  if (
    etag &&
    request.headers
      .get("if-none-match")
      ?.split(",")
      .map((value) => value.trim().replace(/^W\//, ""))
      .includes(etag)
  )
    return new Response(null, { status: 304, headers: { ...originalHeaders, ETag: etag } });
  const bytes = await repo.store.binaryGet(evidence.blobKey!);
  if (!bytes) throw new Error("NOT_FOUND");
  return new Response(bytes, { headers: { ...originalHeaders, ...(etag ? { ETag: etag } : {}) } });
}

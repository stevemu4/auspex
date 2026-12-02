import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
export const sha256 = (b) => createHash("sha256").update(b).digest("hex");
export function keyFromEnv(value) {
  const key = Buffer.from(value || "", "base64");
  if (key.length !== 32) throw Error("BACKUP_KEY_REQUIRED");
  return key;
}
export function seal(bytes, key) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(bytes), c.final()]);
  return Buffer.concat([Buffer.from("AUSPEX01"), iv, c.getAuthTag(), data]);
}
export function unseal(bytes, key) {
  const b = Buffer.from(bytes);
  if (b.subarray(0, 8).toString() !== "AUSPEX01" || b.length < 36) throw Error("INVALID_BACKUP");
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(8, 20));
  d.setAuthTag(b.subarray(20, 36));
  return Buffer.concat([d.update(b.subarray(36)), d.final()]);
}
export function safeKey(key) {
  if (
    typeof key !== "string" ||
    !key ||
    key.startsWith("/") ||
    key.includes("\\") ||
    key.split("/").some((x) => !x || x === "." || x === "..") ||
    /[\x00-\x1f]/.test(key)
  )
    throw Error("UNSAFE_BACKUP_KEY");
  return key;
}
export function weeklyKey(date) {
  const d = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(+d)) throw Error("INVALID_DATE");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
/** Keep latest snapshot per each of 7 Shanghai dates and each of 4 Shanghai weeks. */
export function retention(manifests) {
  const daily = new Set(),
    weekly = new Set(),
    keep = new Set();
  for (const m of [...manifests].sort((a, b) => b.at.localeCompare(a.at))) {
    const day = new Date(Date.parse(m.at) + 28800000).toISOString().slice(0, 10),
      week = weeklyKey(day);
    if (!daily.has(day) && daily.size < 7) {
      daily.add(day);
      keep.add(m.root);
    }
    if (!weekly.has(week) && weekly.size < 4) {
      weekly.add(week);
      keep.add(m.root);
    }
  }
  return manifests.filter((m) => !keep.has(m.root));
}
export async function fullList(store, prefix = "") {
  const out = [];
  let cursor;
  const seen = new Set();
  do {
    const page = await retryTransient(() =>
      store.list({ prefix, paginate: false, limit: 200, cursor, consistency: "strong" }),
    );
    out.push(...page.blobs);
    cursor = page.cursor;
    if (cursor) {
      if (seen.has(cursor)) throw Error("PAGINATION_LOOP");
      seen.add(cursor);
    }
  } while (cursor);
  if (new Set(out.map((x) => x.key)).size !== out.length) throw Error("DUPLICATE_KEYS");
  return out.sort((a, b) => a.key.localeCompare(b.key));
}

export async function pool(items, fn, concurrency = 4) {
  let cursor = 0,
    error;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (!error) {
        const index = cursor++;
        if (index >= items.length) return;
        try {
          await fn(items[index], index);
        } catch (e) {
          error ??= e;
        }
      }
    }),
  );
  if (error) throw error;
}

export async function retryTransient(fn, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  for (let attempt = 0; ; attempt++)
    try {
      return await fn();
    } catch (error) {
      const status = Number(
        /^(?:PagesBlob: )?(?:COS returned |HTTP_)(\d+)/.exec(error?.message || "")?.[1],
      );
      const retryable =
        ["TypeError", "TimeoutError", "AbortError"].includes(error?.name) ||
        [0, 408, 429, 500, 502, 503, 504].includes(status);
      if (!retryable || attempt >= 2) throw error;
      await wait(1000 * 2 ** attempt);
    }
}

const backupRoot = /^backups-v1\/\d{4}-\d{2}-\d{2}\/[a-f0-9-]{36}$/;
const backupObject = /^backups-v1\/\d{4}-\d{2}-\d{2}\/[a-f0-9-]{36}\/\d{6}\.enc$/;
export function entryObjectKey(manifest, entry) {
  const ref = manifest.format === 1 ? manifest.root + "/" + entry.object : entry.ref;
  if (!backupObject.test(ref || "")) throw Error("INVALID_MANIFEST_REFERENCE");
  return ref;
}
export function validateManifest(m) {
  if (
    ![1, 2].includes(m?.format) ||
    !backupRoot.test(m.root || "") ||
    !Number.isFinite(Date.parse(m.at)) ||
    !Array.isArray(m.entries) ||
    !m.entries.length
  )
    throw Error("INVALID_MANIFEST");
  const seen = new Set();
  for (const e of m.entries) {
    if (
      !["database", "blob", "schema"].includes(e.kind) ||
      !Number.isSafeInteger(e.bytes) ||
      e.bytes < 0 ||
      !/^[a-f0-9]{64}$/.test(e.sha256 || "")
    )
      throw Error("INVALID_MANIFEST");
    safeKey(e.key);
    entryObjectKey(m, e);
    const id = e.kind + "/" + e.key;
    if (seen.has(id)) throw Error("INVALID_MANIFEST");
    seen.add(id);
  }
  if (
    m.format === 2 &&
    (!Array.isArray(m.managedRoots) || m.managedRoots.some((r) => !backupRoot.test(r)))
  )
    throw Error("INVALID_MANIFEST");
  return m;
}
/** Prune only objects from known completed snapshots; preserve all live shared references. */
export function retentionObjects(manifests, listing) {
  manifests.forEach(validateManifest);
  const expired = new Set(retention(manifests).map((m) => m.root)),
    kept = manifests.filter((m) => !expired.has(m.root));
  const managed = new Set(manifests.flatMap((m) => [m.root, ...(m.managedRoots || [])]));
  const live = new Set(
    kept.flatMap((m) => [m.root + "/manifest.enc", ...m.entries.map((e) => entryObjectKey(m, e))]),
  );
  return listing
    .map((b) => b.key)
    .filter(
      (k) =>
        managed.has(k.slice(0, k.lastIndexOf("/"))) &&
        !live.has(k) &&
        (backupObject.test(k) || k.endsWith("/manifest.enc")),
    )
    .sort();
}

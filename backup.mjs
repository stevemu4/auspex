import { getStore } from "@edgeone/pages-blob";
import { randomUUID } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { backupGate, completedToday, retrySourceChanges, shanghaiDay } from "./backup-policy.mjs";
import {
  seal,
  unseal,
  sha256,
  keyFromEnv,
  safeKey,
  fullList,
  retention,
  pool,
  retryTransient,
  entryObjectKey,
  validateManifest,
  retentionObjects,
} from "./backup-core.mjs";
const env = process.env,
  mode = process.argv[2] || "backup";
const key = keyFromEnv(env.AUSPEX_BACKUP_KEY);
if (!env.EDGEONE_API_TOKEN || !env.EDGEONE_PROJECT_ID) throw Error("BLOB_CREDENTIALS_REQUIRED");
const options = {
  projectId: env.EDGEONE_PROJECT_ID,
  token: env.EDGEONE_API_TOKEN,
  consistency: "strong",
};
const source = getStore({ name: "auspex-data", ...options }),
  target = getStore({ name: "auspex-backups", ...options });
const binary = (store, k) =>
  retryTransient(async () => {
    const b = await store.get(k, { type: "arrayBuffer", consistency: "strong" });
    if (b === null) throw Error("OBJECT_MISSING");
    return Buffer.from(b);
  });
const privateSet = async (k, b) => {
  await retryTransient(() =>
    target.set(k, b, {
      cacheControl: "private, no-store",
      contentType: "application/octet-stream",
    }),
  );
  if (sha256(await binary(target, k)) !== sha256(b)) throw Error("BACKUP_VERIFY_FAILED");
};
async function rpcOnce(operation, k, after = "") {
  if (
    !/^[a-z0-9-]+$/.test(env.AUSPEX_CLOUDBASE_ENV_ID || "") ||
    !env.AUSPEX_CLOUDBASE_API_KEY ||
    !env.AUSPEX_CLOUDBASE_NAMESPACE
  )
    throw Error("DATABASE_CONFIG_REQUIRED");
  const r = await fetch(
    `https://${env.AUSPEX_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/auspex_objects_v1`,
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30000),
      headers: {
        Authorization: "Bearer " + env.AUSPEX_CLOUDBASE_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_operation: operation,
        p_namespace: env.AUSPEX_CLOUDBASE_NAMESPACE,
        p_key: k,
        p_after: after,
      }),
    },
  );
  if (!r.ok) throw Error("HTTP_" + r.status);
  return r.json();
}
const rpc = (...args) => retryTransient(() => rpcOnce(...args));
async function dbKeys() {
  const keys = [];
  for (const prefix of ["archive-v1/", "collection-v1/"]) {
    let after = "";
    for (;;) {
      const page = await rpc("list", prefix, after);
      if (
        !Array.isArray(page.keys) ||
        page.keys.some((k) => typeof k !== "string" || k <= after || !k.startsWith(prefix))
      )
        throw Error("DATABASE_LIST_INVALID");
      keys.push(...page.keys);
      if (page.keys.length < 200) break;
      after = page.keys.at(-1);
    }
  }
  if (new Set(keys).size !== keys.length) throw Error("DATABASE_LIST_INVALID");
  return keys.sort();
}
const dbGet = async (k) => {
  const r = await rpc("get", k);
  if (typeof r.payload !== "string") throw Error("DATABASE_OBJECT_MISSING");
  JSON.parse(r.payload);
  return Buffer.from(r.payload);
};
const business = (b) => !b.key.startsWith("operations-v1/") && !b.key.startsWith("backups-v1/");
const manifestFor = async (k) => {
  const m = validateManifest(JSON.parse(unseal(await binary(target, k), key)));
  if (m.root + "/manifest.enc" !== k) throw Error("INVALID_MANIFEST");
  return m;
};
async function manifestsFrom(listing) {
  const all = [];
  for (const b of listing.filter((b) => b.key.endsWith("/manifest.enc")))
    all.push(await manifestFor(b.key));
  return all;
}
async function restore() {
  const manifestKey = env.AUSPEX_RESTORE_MANIFEST;
  if (!/^backups-v1\/[\w-]+\/[\w-]+\/manifest.enc$/.test(manifestKey || ""))
    throw Error("RESTORE_MANIFEST_REQUIRED");
  const m = await manifestFor(manifestKey);
  if (m.root + "/manifest.enc" !== manifestKey) throw Error("INVALID_MANIFEST");
  const dir = resolve(env.AUSPEX_RESTORE_DIR || "restore-" + randomUUID());
  await mkdir(dir, { mode: 0o700 });
  await pool(m.entries, async (e) => {
    const b = unseal(await binary(target, entryObjectKey(m, e)), key);
    if (sha256(b) !== e.sha256 || b.length !== e.bytes) throw Error("RESTORE_CHECKSUM_FAILED");
    const path = resolve(dir, e.kind, safeKey(e.key));
    if (!path.startsWith(dir + "/")) throw Error("UNSAFE_BACKUP_KEY");
    await mkdir(resolve(path, ".."), { recursive: true, mode: 0o700 });
    await writeFile(path, b, { mode: 0o600, flag: "wx" });
  });
  console.log(
    JSON.stringify({ state: "restored-to-new-local-directory", objects: m.entries.length }),
  );
}
async function backup() {
  const readStatus = async (k) => {
    const b = await retryTransient(() =>
      source.get(k, { type: "arrayBuffer", consistency: "strong" }),
    );
    return b === null ? null : JSON.parse(Buffer.from(b).toString());
  };
  const priorStatus = await readStatus("operations-v1/backup.json");
  if (env.GITHUB_EVENT_NAME === "schedule" && completedToday(priorStatus, Date.now())) {
    console.log(JSON.stringify({ state: "skipped", reason: "ALREADY_COMPLETED_TODAY" }));
    return;
  }
  const guard = async () =>
    backupGate(
      Date.now(),
      await readStatus("operations-v1/collection/" + shanghaiDay(Date.now()) + ".json"),
    );
  const defer = async (reason) => {
    const status = { at: new Date().toISOString(), state: "deferred", code: reason };
    await source.setJSON("operations-v1/backup-attempt.json", status, {
      cacheControl: "private, no-store",
    });
    console.log(JSON.stringify(status));
  };
  const blocked = await guard();
  if (blocked) {
    await defer(blocked);
    return;
  }
  const at = new Date().toISOString(),
    root = "backups-v1/" + at.slice(0, 10) + "/" + randomUUID();
  await privateSet("operations-v1/write-check.enc", seal(Buffer.from(at), key));
  console.log(JSON.stringify({ stage: "write-access-verified" }));
  const previous = await manifestsFrom(await fullList(target, "backups-v1/"));
  const reusable = new Map();
  for (const m of previous)
    for (const e of m.entries) reusable.set(e.sha256 + ":" + e.bytes, entryObjectKey(m, e));
  let sequence = 0,
    uploadedBytes = 0;
  const result = await retrySourceChanges(
    async (attempt) => {
      const blocked = await guard();
      if (blocked) return { deferred: blocked };
      const snapshotAt = new Date().toISOString(),
        entries = [];
      let reused = 0;
      const beforeBlob = (await fullList(source)).filter(business),
        beforeDb = await dbKeys();
      console.log(
        JSON.stringify({
          stage: "inventory",
          attempt,
          database: beforeDb.length,
          blob: beforeBlob.length,
        }),
      );
      async function save(kind, k, b) {
        safeKey(k);
        const digest = sha256(b),
          cached = reusable.get(digest + ":" + b.length);
        let ref;
        if (cached) {
          const existing = unseal(await binary(target, cached), key);
          if (sha256(existing) !== digest || existing.length !== b.length)
            throw Error("BACKUP_VERIFY_FAILED");
          ref = cached;
          reused++;
        } else {
          ref = root + "/" + String(sequence++).padStart(6, "0") + ".enc";
          const encrypted = seal(b, key);
          await privateSet(ref, encrypted);
          uploadedBytes += encrypted.length;
          reusable.set(digest + ":" + b.length, ref);
        }
        entries.push({ kind, key: k, ref, sha256: digest, bytes: b.length });
        if (entries.length % 200 === 0)
          console.log(
            JSON.stringify({ stage: "encrypted-snapshot", objects: entries.length, reused }),
          );
      }

      await pool(beforeDb, async (k) => save("database", k, await dbGet(k)), 8);
      await pool(beforeBlob, async (b) => save("blob", b.key, await binary(source, b.key)), 8);
      await save(
        "schema",
        "cloudbase-objects.sql",
        await readFile(new URL("./cloudbase-objects.sql", import.meta.url)),
      );
      console.log(JSON.stringify({ stage: "verify-source", objects: entries.length }));
      // Logical snapshot only: compare complete listings and database payload hashes twice.
      if (JSON.stringify(await dbKeys()) !== JSON.stringify(beforeDb))
        throw Error("SOURCE_CHANGED");
      await pool(
        entries.filter((e) => e.kind === "database"),
        async (e) => {
          if (sha256(await dbGet(e.key)) !== e.sha256) throw Error("SOURCE_CHANGED");
        },
        8,
      );
      if (JSON.stringify((await fullList(source)).filter(business)) !== JSON.stringify(beforeBlob))
        throw Error("SOURCE_CHANGED");
      const manifest = {
        format: 2,
        root,
        at: snapshotAt,
        managedRoots: [
          ...new Set([root, ...previous.flatMap((m) => [m.root, ...(m.managedRoots || [])])]),
        ],
        namespace: env.AUSPEX_CLOUDBASE_NAMESPACE,
        consistency: "double-read-stable-logical-export",
        entries,
      };
      await privateSet(root + "/manifest.enc", seal(Buffer.from(JSON.stringify(manifest)), key));
      return { entries, reused, snapshotAt, attempt };
    },
    {
      onRetry: (attempt, code) =>
        console.log(JSON.stringify({ stage: "source-change-retry", attempt, code })),
    },
  );
  if (result.deferred) {
    await defer(result.deferred);
    return;
  }
  const { entries, reused, snapshotAt, attempt } = result;
  await source.setJSON(
    "operations-v1/backup.json",
    {
      at: snapshotAt,
      completedAt: new Date().toISOString(),
      state: "ok",
      objects: entries.length,
      bytes: entries.reduce((n, e) => n + e.bytes, 0),
    },
    { cacheControl: "private, no-store" },
  );
  // Cleanup only complete backups created by this tool; incomplete uploads remain for diagnosis.
  const listing = await fullList(target, "backups-v1/"),
    manifests = await manifestsFrom(listing);
  const expired = retention(manifests),
    pruneKeys = retentionObjects(manifests, listing);
  if (env.AUSPEX_BACKUP_PRUNE === "true")
    await pool(pruneKeys, (k) => retryTransient(() => target.delete(k)), 4);
  console.log(
    JSON.stringify({
      state: "backup-verified",
      attempts: attempt,
      objects: entries.length,
      reused,
      uploaded: sequence,
      uploadedBytes,
      retentionCandidates: expired.length,
      prunedObjects: env.AUSPEX_BACKUP_PRUNE === "true" ? pruneKeys.length : 0,
    }),
  );
}
try {
  if (mode === "restore") await restore();
  else if (mode === "backup") await backup();
  else throw Error("INVALID_MODE");
} catch (error) {
  const code = /^[A-Z_0-9]+$/.test(error?.message || "")
    ? error.message
    : /^[A-Z_]+$/.test(error?.code || "")
      ? error.code
      : "BACKUP_OR_RESTORE_FAILED";
  if (mode === "backup")
    await source
      .setJSON(
        "operations-v1/backup.json",
        { at: new Date().toISOString(), state: "failed", code: "BACKUP_FAILED" },
        { cacheControl: "private, no-store" },
      )
      .catch(() => {});
  const status = /^(?:PagesBlob: )?(?:COS returned |HTTP_)(\d+)/.exec(error?.message || "")?.[1];
  console.error(status ? code + "_HTTP_" + status : code);
  process.exitCode = 1;
}

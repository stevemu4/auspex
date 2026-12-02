import test from "node:test";
import assert from "node:assert/strict";
import { maintenanceStore, writesPaused } from "../lib/archive/maintenance.ts";
import { validTrigger, triggerCredentials } from "../lib/collection/trigger-auth.ts";
import { storageHealth } from "../lib/archive/storage-health.ts";
import { handleXhsRequest } from "../lib/archive/xhs-ingest.ts";
test("maintenance preserves reads and rejects every store mutation, including direct worker calls", async () => {
  let writes = 0;
  const env = { AUSPEX_ARCHIVE_MAINTENANCE: "1" },
    bytes = new Uint8Array([1, 2]).buffer,
    base = {
      get: async () => ({ value: 1 }),
      list: async () => ["a"],
      binaryGet: async () => bytes,
      put: async () => {
        writes++;
      },
      binaryPut: async () => {
        writes++;
      },
    },
    store = maintenanceStore(base, env);
  assert.deepEqual(await store.get("a"), { value: 1 });
  assert.deepEqual(await store.list("a"), ["a"]);
  assert.equal(await store.binaryGet("a"), bytes);
  await assert.rejects(store.put("archive-v1/u/a", {}, true), /ARCHIVE_MAINTENANCE/);
  await assert.rejects(store.binaryPut("a", bytes), /ARCHIVE_MAINTENANCE/);
  assert.equal(writes, 0);
  env.AUSPEX_ARCHIVE_MAINTENANCE = "0";
  await store.put("a", {});
  assert.equal(writes, 1);
  assert.throws(() => writesPaused({ AUSPEX_ARCHIVE_MAINTENANCE: "typo" }), /CONFIG_INVALID/);
});
test("trigger overlap accepts both during handoff and rejects old after retirement", () => {
  const old = "a".repeat(40),
    next = "b".repeat(40),
    env = { AUSPEX_COLLECTION_TOKEN: old, AUSPEX_COLLECTION_TOKEN_NEXT: next };
  assert.equal(validTrigger("Bearer " + old, env), true);
  assert.equal(validTrigger("Bearer " + next, env), true);
  assert.equal(validTrigger("Bearer bad", env), false);
  assert.equal(validTrigger("Bearer " + old, { AUSPEX_COLLECTION_TOKEN: next }), false);
  assert.equal(validTrigger("Bearer " + next, { AUSPEX_COLLECTION_TOKEN: next }), true);
  assert.equal(validTrigger(null, {}), false);
  assert.throws(() => triggerCredentials({ AUSPEX_COLLECTION_TOKEN: "short" }), /INVALID/);
});
test("credential readiness distinguishes expired, missing and explicit non-expiring without exposing secrets", () => {
  const env = {
      AUSPEX_DATABASE_BACKEND: "cloudbase",
      AUSPEX_CLOUDBASE_ENV_ID: "test",
      AUSPEX_CLOUDBASE_NAMESPACE: "test",
      AUSPEX_CLOUDBASE_API_KEY: "secret-not-public",
    },
    now = Date.parse("2026-10-29T00:00:00Z");
  assert.equal(storageHealth(env, now).credential, "expiry-unknown");
  assert.equal(
    storageHealth({ ...env, AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT: "2026-10-30" }, now).credential,
    "expiring",
  );
  assert.equal(
    storageHealth({ ...env, AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT: "2026-10-28" }, now).credential,
    "expired",
  );
  const healthy = storageHealth({ ...env, AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT: "never" }, now);
  assert.equal(healthy.credentialsReady, true);
  assert.equal(JSON.stringify(healthy).includes("secret-not-public"), false);
  assert.equal(
    storageHealth(
      { ...env, AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT: "never", AUSPEX_ARCHIVE_MAINTENANCE: "1" },
      now,
    ).credentialsReady,
    false,
  );
});
test("authenticated XHS delivery is retryable during migration without consuming quota or persisting data", async () => {
  const token = "x".repeat(40),
    env = {
      AUSPEX_XHS_INGEST_TOKEN: token,
      AUSPEX_XHS_OWNER_ID: "owner",
      AUSPEX_XHS_ACCOUNTS: "{}",
      AUSPEX_ARCHIVE_MAINTENANCE: "1",
    };
  const r = await handleXhsRequest(
    new Request("https://example.invalid/api/ingest/xhs", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}",
    }),
    () => {
      throw Error("STORE_MUST_NOT_BE_USED");
    },
    env,
  );
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "ARCHIVE_MAINTENANCE");
});

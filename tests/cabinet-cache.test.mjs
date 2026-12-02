import test from "node:test";
import assert from "node:assert/strict";
import { CabinetCache } from "../app/archive-ui/cabinet-cache.ts";
import { CloudbaseObjectStore } from "../lib/archive/cloudbase-store.ts";
import { traced, storeTelemetrySnapshot, resetStoreTelemetry } from "../lib/archive/telemetry.ts";
test("hover and open share one request, failure is silent until open and click can retry", async () => {
  let failed,
    calls = 0;
  const cache = new CabinetCache(Date.now() + 600000, () =>
    ++calls === 1
      ? new Promise((_, reject) => {
          failed = reject;
        })
      : Promise.resolve([{ id: "a" }]),
  );
  const hover = cache.brand("tea", true),
    click = cache.brand("tea", false);
  failed(Error());
  await Promise.all([hover, click]);
  assert.equal(cache.snapshot().failedBrands.tea, true);
  assert.equal(calls, 1);
  await cache.brand("tea", false);
  await cache.brand("tea", false);
  assert.equal(calls, 2);
  assert.equal(cache.snapshot().brandRows.tea[0].id, "a");
  assert.equal(cache.shouldRefresh(cache.receivedAt + 299999, 300000), false);
  assert.equal(cache.shouldRefresh(cache.receivedAt + 300001, 300000), true);
  const silent = new CabinetCache(1, () => Promise.reject(Error()));
  await silent.brand("tea", true);
  assert.equal(silent.snapshot().failedBrands.tea, undefined);
});
test("CloudBase directory fallback escapes owner underscores; request traces omit identifiers", async () => {
  resetStoreTelemetry();
  let calls = 0;
  const db = new CloudbaseObjectStore(
    {},
    { apiKey: "credential-secret", envId: "fixture", namespace: "private" },
    async (url) => {
      calls++;
      assert.equal(
        new URL(url).searchParams.getAll("object_key")[0],
        "like.archive-v1/private\\_owner/index/*",
      );
      return Response.json([]);
    },
  );
  const reply = await traced("cabinet-layout", async () => {
    await db.legacyDirectoryRows("archive-v1/private_owner/index/");
    return Response.json({ ok: true });
  });
  const data = storeTelemetrySnapshot();
  assert.equal(data.recent.at(-1).calls, calls);
  assert.match(reply.headers.get("Server-Timing"), /db;dur=/);
  assert.doesNotMatch(JSON.stringify(data), /owner|credential-secret|https:/);
});
test("only the unrecognized directory operation can fall back to a REST scan", async () => {
  const cfg = { envId: "fixture", apiKey: "x".repeat(32), namespace: "test" };
  for (const [code, message, status, allowed] of [
    ["DATABASE_22023", "INVALID_STORE_OPERATION", 400, true],
    ["DATABASE_22023", "INVALID_STORE_SCOPE", 400, false],
    ["DATABASE_RESOURCE_ISOLATED", "INVALID_STORE_OPERATION", 503, false],
    ["AUTH_DENIED", "INVALID_STORE_OPERATION", 403, false],
  ]) {
    let calls = 0;
    const db = new CloudbaseObjectStore({}, cfg, async (_url, init) => {
      calls++;
      return init.method === "POST"
        ? Response.json({ code, message }, { status })
        : Response.json([]);
    });
    if (allowed) assert.deepEqual(await db.directoryRows("archive-v1/test/index/"), []);
    else await assert.rejects(db.directoryRows("archive-v1/test/index/"));
    assert.equal(calls, allowed ? 2 : 1);
  }
});
test("return navigation only restores the immediate same-document cabinet entry", async () => {
  const { canRestoreCabinet } = await import("../app/archive-ui/cabinet-history.ts");
  const origin = "https://same.example";
  const check = (url, sameDocument, index = 1) =>
    canRestoreCabinet({ currentEntry: { index }, entries: () => [{ url, sameDocument }] }, origin);
  assert.equal(check(origin + "/", true), true);
  assert.equal(check(origin + "/", false), false);
  assert.equal(check(origin + "/?ingest=1", true), false);
  assert.equal(check("https://outside.example/", true), false);
  assert.equal(check(origin + "/", true, 0), false);
  assert.equal(canRestoreCabinet(undefined, origin), false);
});

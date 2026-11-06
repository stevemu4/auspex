import { test } from "node:test";
import assert from "node:assert/strict";
import { backupGate, completedToday, retrySourceChanges } from "./backup-policy.mjs";
import { pool } from "./backup-core.mjs";
const at = (s) => Date.parse("2026-11-03T" + s + "+08:00");
test("delayed cron avoids the entire collection window including time for an in-flight backup", () => {
  for (const time of ["08:45:00", "09:40:00", "11:34:59"])
    assert.equal(backupGate(at(time), { state: "partial" }), "COLLECTION_WINDOW");
  for (const time of ["03:20:00", "08:44:59", "11:35:00", "13:20:00"])
    assert.equal(backupGate(at(time), { state: "partial" }), null);
  for (const state of ["queued", "running"])
    assert.equal(backupGate(at("13:20:00"), { state }), "COLLECTION_ACTIVE");
});
test("catch-up skips only verified successful backups from the same Shanghai date", () => {
  assert.equal(completedToday({ state: "ok", at: "2026-11-02T19:20:00Z" }, at("13:20:00")), true);
  for (const status of [
    null,
    { state: "failed", at: "2026-11-03T05:00:00Z" },
    { state: "ok", at: "2026-11-02T10:00:00Z" },
    { state: "ok", at: "invalid" },
  ])
    assert.equal(completedToday(status, at("13:20:00")), false);
});
test("source changes retry with bounded backoff; integrity/permission failures do not", async () => {
  const waits = [];
  let calls = 0;
  assert.equal(
    await retrySourceChanges(
      async () => {
        if (++calls < 3) throw Error("SOURCE_CHANGED");
        return "ok";
      },
      { wait: async (ms) => waits.push(ms) },
    ),
    "ok",
  );
  assert.deepEqual(waits, [60000, 120000]);
  calls = 0;
  await assert.rejects(
    retrySourceChanges(
      async () => {
        calls++;
        throw Error("SOURCE_CHANGED");
      },
      { wait: async () => {} },
    ),
    /SOURCE_CHANGED/,
  );
  assert.equal(calls, 3);
  for (const code of ["BACKUP_VERIFY_FAILED", "HTTP_403"]) {
    calls = 0;
    await assert.rejects(
      retrySourceChanges(
        async () => {
          calls++;
          throw Error(code);
        },
        { wait: async () => assert.fail() },
      ),
    );
    assert.equal(calls, 1);
  }
});
test("worker failure drains in-flight writes before another snapshot may start", async () => {
  let finished = false,
    started = 0;
  await assert.rejects(
    pool(
      [1, 2, 3, 4],
      async (i) => {
        started++;
        if (i === 1) throw Error("SOURCE_CHANGED");
        await new Promise((r) => setTimeout(r, 10));
        finished = true;
      },
      2,
    ),
    /SOURCE_CHANGED/,
  );
  assert.equal(finished, true);
  assert.equal(started, 2);
});

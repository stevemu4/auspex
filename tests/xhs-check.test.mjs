import test from "node:test";
import assert from "node:assert/strict";
import { validateXhsCheck, recordXhsCheck } from "../lib/archive/xhs-check.ts";
import { deriveAlerts } from "../lib/ops/alerts.ts";
const now = Date.parse("2026-11-05T04:00:00Z"),
  at = new Date(now).toISOString(),
  payload = {
    runId: "opencli-20",
    finishedAt: at,
    accountsChecked: 13,
    totalAccounts: 13,
    newNotes: 0,
    pushed: 0,
    pending: 0,
    error: null,
  };
test("successful zero-new-post check suppresses missing alert, partial and failed checks remain visible", () => {
  const good = {
    collection: { date: "2026-11-05", state: "done", images: 1 },
    backup: { state: "ok", at },
    quota: { at },
    xhs: { date: "2026-11-04", state: "received" },
  };
  assert.equal(deriveAlerts({ ...good, xhsCheck: validateXhsCheck(payload, now) }, now).length, 0);
  assert.ok(
    deriveAlerts(
      { ...good, xhsCheck: validateXhsCheck({ ...payload, accountsChecked: 2 }, now) },
      now,
    ).some((a) => a.id === "xhs-partial"),
  );
  assert.ok(
    deriveAlerts(
      { ...good, xhsCheck: validateXhsCheck({ ...payload, error: "OPENCLI_LOGIN_REQUIRED" }, now) },
      now,
    ).some((a) => a.id === "xhs-error"),
  );
});
test("status cannot claim full success with pending delivery or stale/invalid metadata", () => {
  assert.notEqual(validateXhsCheck({ ...payload, pending: 1 }, now).state, "checked");
  for (const change of [
    { accountsChecked: 14 },
    { error: "private token" },
    { finishedAt: "2020-01-01" },
    { pushed: -1 },
    { runId: "https://private" },
  ])
    assert.throws(() => validateXhsCheck({ ...payload, ...change }, now));
});
test("status ingestion uses collector credentials and performs no archive or model mutation", async () => {
  const env = {
    AUSPEX_XHS_INGEST_TOKEN: "a".repeat(40),
    AUSPEX_XHS_OWNER_ID: "owner",
    AUSPEX_XHS_ACCOUNTS: "{}",
  };
  const writes = [];
  const store = {
    list: async () => [],
    get: async () => null,
    put: async (k, v) => {
      if (!k.includes("ingest-locks")) writes.push([k, v]);
    },
  };
  const req = (auth) =>
    new Request("https://example.test/api/ingest/xhs/status", {
      method: "POST",
      headers: { authorization: auth, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  assert.equal((await recordXhsCheck(req("bad"), store, env, now)).status, 401);
  assert.equal(writes.length, 0);
  assert.equal(
    (await recordXhsCheck(req("Bearer " + env.AUSPEX_XHS_INGEST_TOKEN), store, env, now)).status,
    200,
  );
  assert.equal(writes[0][0], "operations-v1/xhs-check.json");
  assert.equal(writes[0][1].state, "checked");
});
test("the last complete check survives later failures and a multi-day gap becomes an error with its time", async () => {
  const env = {
    AUSPEX_XHS_INGEST_TOKEN: "a".repeat(40),
    AUSPEX_XHS_OWNER_ID: "owner",
    AUSPEX_XHS_ACCOUNTS: "{}",
  };
  const saved = new Map();
  const store = {
    list: async () => [],
    get: async (k) => saved.get(k),
    put: async (k, v) => void saved.set(k, v),
  };
  const send = (body, when) =>
    recordXhsCheck(
      new Request("https://example.test/api/ingest/xhs/status", {
        method: "POST",
        headers: { authorization: "Bearer " + "a".repeat(40) },
        body: JSON.stringify(body),
      }),
      store,
      env,
      when,
    );
  assert.equal((await send(payload, now)).status, 200);
  const later = now + 3 * 86400000;
  const failed = { ...payload, finishedAt: new Date(later).toISOString(), accountsChecked: 0 };
  assert.equal((await send({ ...failed, error: "OPENCLI_LOGIN_REQUIRED" }, later)).status, 200);
  assert.equal(saved.get("operations-v1/xhs-check.json").state, "error");
  await send(
    { ...payload, finishedAt: new Date(later - 3600000).toISOString(), error: "OPENCLI_TIMEOUT" },
    later,
  );
  assert.equal(saved.get("operations-v1/xhs-check.json").code, "OPENCLI_LOGIN_REQUIRED");
  const lastOk = saved.get("operations-v1/xhs-last-ok.json");
  assert.equal(lastOk.finishedAt, at);
  const base = {
    collection: { date: "2026-11-08", state: "done", images: 1 },
    backup: { state: "ok", at: new Date(later).toISOString() },
    quota: { at: new Date(later).toISOString() },
    xhs: null,
  };
  const alerts = deriveAlerts(
    { ...base, xhsCheck: saved.get("operations-v1/xhs-check.json"), xhsLastOk: lastOk },
    later,
  );
  const stale = alerts.find((a) => a.id === "xhs-stale");
  assert.equal(stale.level, "error");
  assert.match(stale.message, /已 3 天没有完整检查；上次完整检查 11-05 12:00（北京时间）/);
  // No recorded success means the gap is unknown: no invented duration.
  assert.equal(
    deriveAlerts({ ...base, xhsCheck: saved.get("operations-v1/xhs-check.json") }, later).some(
      (a) => a.id === "xhs-stale",
    ),
    false,
  );
  // A complete check today clears it.
  assert.equal(
    deriveAlerts(
      {
        ...base,
        xhsCheck: validateXhsCheck({ ...failed, accountsChecked: 13 }, later),
        xhsLastOk: lastOk,
      },
      later,
    ).some((a) => a.id === "xhs-stale"),
    false,
  );
});
test("CO04 / BE-07 incomplete details remain partial and use collector finish day", () => {
  const check = validateXhsCheck(
    { ...payload, detailsLimited: true, error: "INCOMPLETE_NOTES" },
    now + 86400000,
  );
  assert.equal(check.state, "partial");
  assert.equal(check.dayExhausted, false);
  assert.equal(check.date, "2026-11-05");
  assert.equal(
    validateXhsCheck({ ...payload, detailsLimited: true, dayExhausted: true }, now).dayExhausted,
    true,
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { deriveAlerts, readOpsAlerts } from "../lib/ops/alerts.ts";
const now = Date.parse("2026-11-04T10:40:00Z"),
  at = new Date(now).toISOString(),
  good = {
    collection: { date: "2026-11-04", state: "running", at },
    backup: { state: "ok", at },
    quota: { at },
    xhs: { date: "2026-11-04", state: "received" },
  };
test("a failed tick is visible even when the durable run remains running", async () => {
  const attempt = { date: "2026-11-04", state: "error", code: "DATABASE_AUTH_FAILED", at };
  const values = {
    "operations-v1/collection/2026-11-04.json": good.collection,
    "operations-v1/backup.json": good.backup,
    "operations-v1/quota.json": good.quota,
    "operations-v1/xhs.json": good.xhs,
    "operations-v1/attempt.json": attempt,
  };
  const result = await readOpsAlerts({ get: async (key) => values[key] || null }, now);
  const alert = result.alerts.find((a) => a.id === "collection-error");
  assert.equal(alert.level, "error");
  assert.match(alert.message, /DATABASE_AUTH_FAILED/);
});
test("successful continuation clears failure alert, previous-day failures are ignored, unsafe messages are not rendered", () => {
  for (const attempt of [
    { date: "2026-11-04", state: "running" },
    { date: "2026-11-03", state: "error", code: "DATABASE_AUTH_FAILED" },
  ])
    assert.equal(
      deriveAlerts({ ...good, attempt }, now).some((a) => a.id === "collection-error"),
      false,
    );
  const alerts = deriveAlerts(
    {
      ...good,
      attempt: { date: "2026-11-04", state: "error", code: "https://example.com?token=private" },
    },
    now,
  );
  assert.equal(
    alerts.some((a) => a.message.includes("private")),
    false,
  );
  assert.match(alerts.find((a) => a.id === "collection-error").message, /COLLECTION_FAILED/);
});

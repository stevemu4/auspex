import { test } from "node:test";
import assert from "node:assert/strict";
import { billingDate } from "./quota-core.mjs";
test("Tencent local billing dates never shift when runner timezone is UTC", () => {
  assert.equal(billingDate("2026-11-02 21:23:03"), "2026-11-02");
  assert.equal(billingDate("2026-11-02T18:00:00Z"), "2026-11-03");
  assert.equal(billingDate("2026-11-02T21:23:03+08:00"), "2026-11-02");
  assert.throws(() => billingDate("2026-02-31 12:00:00"), /INVALID_BILLING_CYCLE/);
});

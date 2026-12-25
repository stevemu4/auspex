import test from "node:test";
import assert from "node:assert/strict";
import { priceWindow } from "../shared/model-pricing.ts";
import { holidays } from "../lib/uplift/params.ts";
import { fetchMeteredJson } from "../shared/provider-metering.ts";
import { spendSnapshot } from "../shared/spend-budget.ts";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
test("2027 CNY pricing and sales exclusions agree", () => {
  assert(holidays.has("2027-02-08"));
  assert(!holidays.has("2027-02-15"));
  assert.equal(priceWindow(Date.parse("2027-02-08T10:00:00+08:00"), {}), "offpeak");
});
function call(store, key, code, system = true) {
  const model = "deepseek-v4-pro";
  return fetchMeteredJson(
    "https://example.invalid",
    {
      method: "POST",
      body: JSON.stringify({
        max_tokens: 1500,
        model,
        messages: [{ role: "user", content: [{ type: "image_url" }] }],
      }),
    },
    {
      provider: "deepseek",
      model,
      startedAt: Date.now(),
      endpoint: "/chat/completions",
      requestKey: key,
      attribution: system
        ? { kind: "system", operation: "collection" }
        : { kind: "account", accountId: "user", operation: "extract" },
    },
    store,
    async () => Response.json({ error: { message: "fixture" } }, { status: code }),
  );
}
test("explicit refusals release quota, unknown outcomes guard human headroom", async () => {
  const store = new MemoryLedger();
  await call(store, "a", 400);
  await call(store, "b", 429);
  assert.equal((await spendSnapshot(store)).spentNanoCny, 0);
  await call(store, "c", 503);
  assert((await spendSnapshot(store)).spentNanoCny > 9e9);
  await assert.rejects(call(store, "d", 500), /GLOBAL_SPEND_CAP/);
  await call(store, "e", 400, false);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import {
  readSpendSettings,
  saveSpendSettings,
  requireSpendRoom,
  spendSnapshot,
  worstCallNanoCny,
} from "../shared/spend-budget.ts";
import { recordProviderCall, fetchMeteredJson } from "../shared/provider-metering.ts";
import { CollectionStore } from "../lib/collection/state.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { defaults } from "../lib/collection/sources.ts";
import { defaultSettings, validateSettings, dayKey } from "../lib/collection/config.ts";
const call = (startedAt, key) => ({
  provider: "deepseek",
  endpoint: "/v1/tools/search",
  model: "deepseek-flash",
  startedAt,
  requestKey: key,
  outcome: "ok",
  toolResult: "nonempty",
  usage: null,
});
test("legacy settings default to 20; settings have optimistic versions and 1-50 bounds", async () => {
  const store = new MemoryLedger();
  assert.equal((await readSpendSettings(store)).dailySpendCapCny, 20);
  const legacy = { ...defaultSettings };
  delete legacy.dailySpendCapCny;
  assert.equal(validateSettings(legacy).dailySpendCapCny, 20);
  assert.equal((await saveSpendSettings(10, 0, store)).version, 1);
  await assert.rejects(saveSpendSettings(15, 0, store), /VERSION_CONFLICT/);
  await assert.rejects(saveSpendSettings(0.05, 1, store), /INVALID/);
});
test("money gate includes unknown calls, exact boundary, reservation and Beijing midnight", async () => {
  const store = new MemoryLedger(),
    now = Date.parse("2026-11-03T15:59:59Z");
  for (let i = 0; i < 10; i++) await recordProviderCall(call(now, String(i)), store);
  assert.equal((await spendSnapshot(store, now)).spentNanoCny, 50_000_000);
  await assert.rejects(requireSpendRoom(1, store, now, 0.05), /GLOBAL_SPEND_CAP/);
  await requireSpendRoom(1, store, now + 2000, 0.05);
  await assert.rejects(requireSpendRoom(51_000_000, store, now + 2000, 0.05), /GLOBAL_SPEND_CAP/);
  await recordProviderCall(
    { ...call(now + 2000, "unknown"), endpoint: "/unknown", model: "future" },
    store,
  );
  await assert.rejects(requireSpendRoom(1, store, now + 2000, 0.05), /GLOBAL_SPEND_CAP/);
});
test("ledger errors fail closed and only fresh explicit balance exhaustion blocks", async () => {
  const store = new MemoryLedger(),
    now = Date.now();
  await assert.rejects(
    requireSpendRoom(
      1,
      {
        ...store,
        list: async () => {
          throw Error("offline");
        },
      },
      now,
    ),
    /SPEND_LEDGER_UNAVAILABLE/,
  );
  await store.setJSON("operations-v1/balance.json", {
    at: new Date(now).toISOString(),
    state: "unavailable",
  });
  await requireSpendRoom(1, store, now);
  await store.setJSON("operations-v1/balance.json", {
    at: new Date(now).toISOString(),
    available: false,
  });
  await assert.rejects(requireSpendRoom(1, store, now), /BALANCE_EXHAUSTED/);
  await requireSpendRoom(1, store, now + 600001);
});
test("worst-call reserve includes input/output and a full image context", () => {
  assert.equal(worstCallNanoCny("/v1/tools/search", "deepseek-flash", {}), 5_000_000);
  assert.ok(
    worstCallNanoCny("/chat/completions", "deepseek-flash", {
      messages: [{ content: "你好" }],
      max_tokens: 7000,
    }) > 56_000_000,
  );
  assert.ok(
    worstCallNanoCny("/chat/completions", "deepseek-flash", {
      messages: [{ content: [{ type: "image_url", image_url: { url: "https://example.com/a" } }] }],
      max_tokens: 7000,
    }) > 2e9,
  );
});
test("blocked wrapper makes no network call; successful reserve is replaced by exact cost", async () => {
  const before = process.env.AUSPEX_SPEND_GATE_ENABLED;
  process.env.AUSPEX_SPEND_GATE_ENABLED = "true";
  try {
    const store = new MemoryLedger();
    await saveSpendSettings(1, 0, store);
    let calls = 0;
    const transport = async () => {
      calls++;
      return Response.json({ results: [{ url: "https://example.com" }] });
    };
    const c = call(Date.now(), "first");
    await fetchMeteredJson("https://api.deepseek.com/v1/tools/search", {}, c, store, transport);
    assert.equal((await spendSnapshot(store)).spentNanoCny, 5_000_000);
    const fail = { ...c, endpoint: "/chat/completions", requestKey: "too-large" };
    await assert.rejects(
      fetchMeteredJson(
        "https://api.deepseek.com/chat/completions",
        { body: JSON.stringify({ messages: [], max_tokens: 200000 }) },
        fail,
        store,
        transport,
      ),
      /GLOBAL_SPEND_CAP/,
    );
    assert.equal(calls, 1);
  } finally {
    if (before === undefined) delete process.env.AUSPEX_SPEND_GATE_ENABLED;
    else process.env.AUSPEX_SPEND_GATE_ENABLED = before;
  }
});
test("isolated .05 cap stops paid calls but processes RSS and direct fetch, then budget_reached", async () => {
  const before = process.env.AUSPEX_SPEND_GATE_ENABLED;
  process.env.AUSPEX_SPEND_GATE_ENABLED = "true";
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "budget-"));
  try {
    const ledger = new MemoryLedger(),
      store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner");
    for (let i = 0; i < 10; i++) await recordProviderCall(call(Date.now(), String(i)), ledger);
    await state.save("settings", { ...defaultSettings, enabled: true });
    const run = await startRun(state, true),
      rss = defaults().find((s) => s.kind === "rss");
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: ["search-heytea", rss.id], backfillAt: new Date().toISOString() },
      run.version,
    );
    let rssCalls = 0,
      direct = 0,
      paid = 0;
    const provider = {
      search: async () => {
        paid++;
        return [];
      },
      analyze: async () => {
        paid++;
        throw Error("PAID_SHOULD_NOT_RUN");
      },
      document: async (_n, options) => {
        assert.equal(options.freeOnly, true);
        direct++;
        return { body: "evidence retained", images: [] };
      },
      json: async () => {
        paid++;
        return {};
      },
    };
    const dependencies = {
      ledger,
      capOverride: 0.05,
      sourceFetch: async () => {
        rssCalls++;
        return [
          {
            url: "https://example.com/news",
            title: "喜茶测试",
            brand: "heytea",
            body: "snippet",
            images: [],
            publishedAt: null,
            fullText: false,
          },
        ];
      },
    };
    for (let i = 0; i < 6; i++) await tick(store, "owner", provider, undefined, dependencies);
    assert.equal(rssCalls, 1);
    assert.equal(direct, 1);
    assert.equal(paid, 0);
    assert.equal((await state.read("runs/" + dayKey())).status, "budget_reached");
    assert.equal((await state.list("items"))[0].fullText, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    if (before === undefined) delete process.env.AUSPEX_SPEND_GATE_ENABLED;
    else process.env.AUSPEX_SPEND_GATE_ENABLED = before;
  }
});

test("exhausted global ledger prevents account quota reservation", async () => {
  const { gateAccountCharge } = await import("../shared/spend-budget.ts");
  const before = process.env.AUSPEX_SPEND_GATE_ENABLED;
  process.env.AUSPEX_SPEND_GATE_ENABLED = "true";
  try {
    const store = new MemoryLedger(),
      now = Date.now();
    await saveSpendSettings(1, 0, store);
    for (let i = 0; i < 10; i++)
      await recordProviderCall(
        { ...call(now, "unknown" + i), endpoint: "/unknown", model: "future" },
        store,
      );
    let charged = 0;
    await assert.rejects(
      gateAccountCharge(
        async () => {
          charged++;
          return { allowed: true };
        },
        store,
        now,
      ),
      /GLOBAL_SPEND_CAP/,
    );
    assert.equal(charged, 0);
  } finally {
    if (before === undefined) delete process.env.AUSPEX_SPEND_GATE_ENABLED;
    else process.env.AUSPEX_SPEND_GATE_ENABLED = before;
  }
});

test("Agent environment flag enforces budget even when process environment flag is off", async () => {
  const previous = process.env.AUSPEX_SPEND_GATE_ENABLED;
  delete process.env.AUSPEX_SPEND_GATE_ENABLED;
  try {
    const store = new MemoryLedger();
    await saveSpendSettings(1, 0, store);
    let calls = 0;
    await assert.rejects(
      fetchMeteredJson(
        "https://api.deepseek.com/chat/completions",
        { body: JSON.stringify({ messages: [], max_tokens: 200000 }) },
        { ...call(Date.now(), "agent-env"), endpoint: "/chat/completions", spendGateEnabled: true },
        store,
        async () => {
          calls++;
          return Response.json({});
        },
      ),
      /GLOBAL_SPEND_CAP/,
    );
    assert.equal(calls, 0);
  } finally {
    if (previous !== undefined) process.env.AUSPEX_SPEND_GATE_ENABLED = previous;
  }
});

test("unpriced models and missing or negative token limits fail closed", () => {
  for (const [model, body] of [
    ["unknown", { max_tokens: 10 }],
    ["deepseek-flash", {}],
    ["deepseek-flash", { max_tokens: -10 }],
  ])
    assert.throws(
      () => worstCallNanoCny("/chat/completions", model, body),
      /SPEND_LEDGER_UNAVAILABLE/,
    );
});

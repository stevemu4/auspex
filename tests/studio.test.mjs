import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { adminConfig, publicConfig, nextConfig, readConfig } from "../lib/studio/settings.ts";
import { generate, imageKey } from "../lib/studio/generate.ts";
function fixture() {
  const rows = new Map(),
    reserved = new Set();
  const store = {
    get: async (k) => rows.get(k) ?? null,
    put: async (k, v) => rows.set(k, v),
    binaryPut: async (k, v) => rows.set(k, v),
  };
  const ledger = {
    latest: async () => ({ dailySpendCapCny: 20, version: 1 }),
    setJSON: async (k, v) => rows.set(k, structuredClone(v)),
    reserveProviderCall: async (k, v, n, cap) => {
      assert.ok(n > 0 && n <= cap);
      if (reserved.has(k)) throw Error("duplicate");
      reserved.add(k);
      rows.set(k, structuredClone(v));
    },
  };
  return { rows, store, ledger };
}
test("studio configuration masks the key and requires replacement on an endpoint change", async () => {
  const { store } = fixture(),
    old = await readConfig(store);
  const cfg = nextConfig(old, { ...old, key: "fixture-only", enabled: true });
  assert.equal(adminConfig(cfg).hasKey, true);
  assert.ok(!JSON.stringify([adminConfig(cfg), publicConfig(cfg)]).includes("fixture-only"));
  assert.throws(
    () => nextConfig(cfg, { ...cfg, baseUrl: "https://example.com", key: "" }),
    /STUDIO_NEW_KEY/,
  );
  assert.throws(() => nextConfig(cfg, { ...cfg, revision: "old" }), /VERSION_CONFLICT/);
});
test("studio records tokens and images, isolates parent responses, and reserves before sending", async () => {
  const { store, ledger, rows } = fixture(),
    old = await readConfig(store),
    cfg = nextConfig(old, { ...old, key: "fixture-only", enabled: true });
  const body = {
    revision: cfg.revision,
    prompt: "draw",
    model: "gpt-6.2-sol",
    effort: "medium",
    output: "image",
    requestId: randomUUID(),
  };
  const png = Buffer.alloc(32);
  Buffer.from("89504e470d0a1a0a", "hex").copy(png);
  let sent = 0;
  const send = async (url, key, args) => {
    sent++;
    assert.equal(args.max_tool_calls, 1);
    return Response.json({
      status: "completed",
      id: "resp_fixture",
      usage: { input_tokens: 12, output_tokens: 18 },
      output: [{ type: "image_generation_call", result: png.toString("base64") }],
    });
  };
  const turn = await generate(store, "user1", cfg, body, ledger, send);
  assert.equal(turn.images.length, 1);
  assert.ok(rows.has(imageKey("user1", turn.images[0])));
  assert.ok(!rows.has(imageKey("user2", turn.images[0])));
  const final = [...rows.entries()].find(([k]) => k.startsWith("provider-usage-events/"))[1];
  assert.equal(final.studio.images, 1);
  assert.equal(final.studio.totalTokens, 30);
  assert.equal(final.deepseek.requests, 0);
  await assert.rejects(
    generate(store, "user2", cfg, { ...body, parent: turn.turnId }, ledger, send),
    /STUDIO_CONTEXT/,
  );
  await assert.rejects(generate(store, "user1", cfg, body, ledger, send), /duplicate/);
  assert.equal(sent, 1);
});

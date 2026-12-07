import assert from "node:assert/strict";
import test from "node:test";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";

import {
  buildResearchQueries,
  classifySourceUrl,
  collectPublicResearch,
  searchResearchWeb,
  extractPageTemporalMetadata,
  normalizePublicUrl,
} from "../app/api/research/search-provider.ts";

test("builds separate web, WeChat and Xiaohongshu searches", () => {
  const queries = buildResearchQueries("林里", "世界杯黄皮项目");
  assert.equal(queries.length, 3);
  assert.deepEqual(
    queries.map((query) => query.category),
    ["web", "wechat", "xiaohongshu"],
  );
  assert.equal(queries[1].domain, "mp.weixin.qq.com");
  assert.equal(queries[2].domain, "xiaohongshu.com");
});

test("normalizes only public HTTPS result URLs", () => {
  assert.equal(
    normalizePublicUrl("https://mp.weixin.qq.com/s/example#section"),
    "https://mp.weixin.qq.com/s/example",
  );
  assert.equal(normalizePublicUrl("http://example.com/article"), "");
  assert.equal(normalizePublicUrl("https://127.0.0.1/private"), "");
  assert.equal(normalizePublicUrl("not a url"), "");
});

test("classifies platform sources", () => {
  assert.equal(classifySourceUrl("https://mp.weixin.qq.com/s/example"), "wechat");
  assert.equal(classifySourceUrl("https://www.xiaohongshu.com/explore/example"), "xiaohongshu");
  assert.equal(classifySourceUrl("https://example.com/article"), "web");
});

test("extracts publication time and explicit event year from source pages", () => {
  const metadata = extractPageTemporalMetadata(`
    <html>
      <head>
        <meta property="article:published_time" content="2026-06-17T11:18:35+08:00">
      </head>
      <body>
        <article>随着2026世界杯的战火重燃，林里同步开启夏日活动。</article>
      </body>
    </html>
  `);
  assert.equal(metadata.publishedAt, "2026-06-17T11:18:35+08:00");
  assert.match(metadata.excerpt, /2026世界杯/);
});

test("uses the metered search tool and attributes each call to the research account", async (t) => {
  const old = process.env.RBB_KEY;
  process.env.RBB_KEY = "fixture";
  t.after(() => {
    if (old === undefined) delete process.env.RBB_KEY;
    else process.env.RBB_KEY = old;
  });
  const store = new MemoryLedger();
  const transport = async (url, init) => {
    assert.equal(url, "https://api.deepseek.com/v1/tools/search");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture");
    const { query, count, need_content } = JSON.parse(init.body);
    assert.ok(count <= 8 && need_content);
    const host = query.match(/site:([a-z.]+)/)?.[1] || "example.com";
    return Response.json({ results: [{ url: `https://${host}/report`, title: "Report" }] });
  };
  const result = await collectPublicResearch({
    brand: "林里",
    project: "世界杯黄皮项目",
    searchWeb: (query, count) => searchResearchWeb(query, count, "research-user", store, transport),
    readPage: async () =>
      '<meta property="article:published_time" content="2026-07-01"><p>2026世界杯活动启动。</p>',
  });
  assert.equal(result.provider, "deepseek");
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.sources.map((s) => s.category).sort(), ["web", "wechat", "xiaohongshu"]);
  assert.equal(result.sources[0].publishedAt, "2026-07-01");
  const events = [...store.data.entries()]
    .filter(([key]) => key.startsWith("provider-usage-events/"))
    .map(([, event]) => event);
  assert.equal(events.length, 3);
  for (const event of events) {
    assert.deepEqual(event.call.attribution, {
      kind: "account",
      accountId: "research-user",
      operation: "research",
    });
    assert.equal(event.deepseek.toolRequests, 1);
    assert.ok(event.deepseek.cost.maxNanoCny > 0);
  }
});
test("stops further search calls when the budget gate rejects a reservation", async () => {
  let calls = 0;
  await assert.rejects(
    collectPublicResearch({
      brand: "test",
      project: "test",
      searchWeb: async () => {
        calls++;
        throw Error("GLOBAL_SPEND_CAP");
      },
    }),
    /GLOBAL_SPEND_CAP/,
  );
  assert.equal(calls, 1);
});
test("a failed platform search keeps the available public evidence", async () => {
  const result = await collectPublicResearch({
    brand: "test",
    project: "test",
    searchWeb: async (query) => {
      if (query.includes("site:")) throw Error("DeepSeek HTTP 503");
      return [{ url: "https://example.com/report", title: "Report" }];
    },
    readPage: async () => "",
  });
  assert.equal(result.sources.length, 1);
  assert.equal(result.warnings.length, 2);
});

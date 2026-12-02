import assert from "node:assert/strict";
import test from "node:test";

import {
  buildResearchQueries,
  classifySourceUrl,
  collectPublicResearch,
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
  assert.deepEqual(queries[1].includeDomains, ["mp.weixin.qq.com"]);
  assert.deepEqual(queries[2].includeDomains, ["xiaohongshu.com"]);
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

test("uses Tavily results and preserves platform evidence", async () => {
  const previousKey = process.env.RBB_SEARCH_KEY;
  process.env.RBB_SEARCH_KEY = "tvly-test";
  const requests = [];
  const mockFetch = async (url, init = {}) => {
    if (String(url) !== "https://api.tavily.com/search") {
      return new Response(
        `<html><head><meta property="article:published_time" content="2026-07-01"></head><body>随着2026世界杯活动启动，品牌推出新品。</body></html>`,
        { status: 200, headers: { "Content-Type": "text/html" } },
      );
    }
    const body = JSON.parse(init.body);
    requests.push(body);
    const domain = body.include_domains?.[0];
    const resultUrl =
      domain === "mp.weixin.qq.com"
        ? "https://mp.weixin.qq.com/s/wechat"
        : domain === "xiaohongshu.com"
          ? "https://www.xiaohongshu.com/explore/xhs"
          : "https://brand.example.com/campaign";
    return new Response(
      JSON.stringify({
        results: [
          {
            title: `Result for ${domain || "web"}`,
            url: resultUrl,
            content: "A factual source snippet.",
            published_date: "2026-07-01",
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const result = await collectPublicResearch({
      brand: "林里",
      project: "世界杯黄皮项目",
      fetchImpl: mockFetch,
      readPage: async (url) => (await mockFetch(url)).text(),
    });
    assert.equal(result.provider, "tavily");
    assert.equal(result.sources.length, 3);
    assert.deepEqual(
      result.sources.map((source) => source.category).sort(),
      ["web", "wechat", "xiaohongshu"].sort(),
    );
    assert.equal(requests.length, 3);
    assert.ok(requests.every((request) => request.search_depth === "basic"));
    assert.ok(requests.every((request) => request.include_usage === true));
    const webSource = result.sources.find((source) => source.category === "web");
    assert.match(webSource.snippet, /2026世界杯/);
  } finally {
    if (previousKey === undefined) delete process.env.RBB_SEARCH_KEY;
    else process.env.RBB_SEARCH_KEY = previousKey;
  }
});

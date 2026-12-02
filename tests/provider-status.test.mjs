import assert from "node:assert/strict";
import test from "node:test";

import { fetchTavilyStatus } from "../app/provider-status.ts";

test("reads Tavily plan usage with project scoping", async () => {
  const previous = {
    searchKey: process.env.RBB_SEARCH_KEY,
    project: process.env.TAVILY_PROJECT,
  };
  process.env.RBB_SEARCH_KEY = "test-search-key";
  process.env.TAVILY_PROJECT = "auspex-test";
  try {
    const status = await fetchTavilyStatus(async (url, init) => {
      assert.equal(String(url), "https://api.tavily.com/usage");
      assert.equal(init.headers.Authorization, "Bearer test-search-key");
      assert.equal(init.headers["X-Project-ID"], "auspex-test");
      return new Response(
        JSON.stringify({
          account: {
            current_plan: "Bootstrap",
            plan_usage: 1250,
            plan_limit: 15000,
            search_usage: 1120,
            paygo_usage: 0,
          },
        }),
        { status: 200 },
      );
    });
    assert.equal(status.state, "available");
    assert.equal(status.currentPlan, "Bootstrap");
    assert.equal(status.remaining, 13750);
    assert.equal(status.searchUsage, 1120);
  } finally {
    if (previous.searchKey === undefined) {
      delete process.env.RBB_SEARCH_KEY;
    } else {
      process.env.RBB_SEARCH_KEY = previous.searchKey;
    }
    if (previous.project === undefined) delete process.env.TAVILY_PROJECT;
    else process.env.TAVILY_PROJECT = previous.project;
  }
});

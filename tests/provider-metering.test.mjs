import assert from "node:assert/strict";
import test from "node:test";

import {
  emptyProviderUsage,
  mergeProviderUsage,
  normalizeModelTokenUsage,
  shanghaiUsageDate,
} from "../shared/provider-metering.ts";

test("normalizes DeepSeek and OpenAI-compatible token usage", () => {
  assert.deepEqual(
    normalizeModelTokenUsage({
      prompt_tokens: 1200,
      completion_tokens: 340,
      total_tokens: 1540,
    }),
    {
      promptTokens: 1200,
      completionTokens: 340,
      totalTokens: 1540,
      usageReported: true,
    },
  );
  assert.deepEqual(
    normalizeModelTokenUsage({
      input_tokens: 20,
      output_tokens: 8,
    }),
    {
      promptTokens: 20,
      completionTokens: 8,
      totalTokens: 28,
      usageReported: true,
    },
  );
});

test("merges daily provider counters without storing request content", () => {
  const current = emptyProviderUsage("2026-07-30");
  const next = mergeProviderUsage(current, {
    deepseek: {
      requests: 1,
      promptTokens: 1200,
      completionTokens: 340,
      totalTokens: 1540,
    },
    tavily: { requests: 3, credits: 3 },
  });
  assert.equal(next.deepseek.requests, 1);
  assert.equal(next.deepseek.totalTokens, 1540);
  assert.equal(next.tavily.requests, 3);
  assert.equal(next.tavily.credits, 3);
  assert.deepEqual(
    Object.keys(next).sort(),
    ["deepseek", "tavily", "updatedAt", "usageDate"].sort(),
  );
});

test("uses the Shanghai calendar day for provider metering", () => {
  assert.equal(shanghaiUsageDate(Date.parse("2026-07-29T16:30:00.000Z")), "2026-07-30");
});

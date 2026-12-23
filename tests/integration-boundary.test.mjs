import { test } from "node:test";
import assert from "node:assert/strict";
import { boundedBody } from "../lib/archive/limited-body.ts";
import { assertSameOrigin } from "../lib/archive/origin.ts";
import { indexFingerprint, indexSchema } from "../lib/packaging/fingerprint.ts";
import { worstCallNanoCny } from "../shared/spend-budget.ts";
test("index fingerprint binds category and archive links", () => {
  const rows = [{ form: "礼盒" }];
  assert.notEqual(indexFingerprint(rows, []), indexFingerprint([{ form: "杯套" }], []));
  assert.notEqual(
    indexFingerprint(rows, [{ archiveCaseId: "a" }]),
    indexFingerprint(rows, [{ archiveCaseId: "b" }]),
  );
  assert.match(indexSchema, /v3$/);
});
test("streamed bodies enforce the byte limit without trusting header", async () => {
  for (const size of [undefined, "1", "500"]) {
    const req = new Request("https://example.test", {
      method: "POST",
      body: "本地",
      headers: size ? { "content-length": size } : {},
    });
    await assert.rejects(boundedBody(req, 4), /INVALID_FIELDS/);
  }
});
test("origin fallback is deployment-specific", () => {
  const previous = { ...process.env };
  try {
    process.env.NODE_ENV = "production";
    process.env.AUSPEX_PUBLIC_ORIGIN = "https://auspex.linlee.com.cn";
    const req = (host, origin) => new Request("http://internal/", { headers: { host, origin } });
    assertSameOrigin(req("internal", "https://auspex.linlee.com.cn"));
    assert.throws(() => assertSameOrigin(req("internal", "https://auspex-ai.cn")), /CROSS_ORIGIN/);
    assert.throws(
      () => assertSameOrigin(req("auspex-ai.cn", "https://auspex.linlee.com.cn")),
      /CROSS_ORIGIN/,
    );
  } finally {
    process.env = previous;
  }
});
test("unpriced models fail closed even with a token limit", () => {
  assert.throws(
    () =>
      worstCallNanoCny("/v1/chat/completions", "unknown-integration-model", { max_tokens: 300 }),
    /SPEND_LEDGER_UNAVAILABLE/,
  );
});

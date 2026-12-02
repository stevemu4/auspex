import assert from "node:assert/strict";
import test from "node:test";
import { readAgentHttpError } from "../shared/agent-http-error.ts";

test("recognizes an EdgeOne HTML startup failure without showing HTML", async () => {
  const failure = await readAgentHttpError(
    new Response(
      "<html><p>(Code: INTERNAL_CLOUD_FUNCTION_NOT_READY)</p><script>untrusted()</script></html>",
      { status: 500, headers: { "Content-Type": "text/html" } },
    ),
  );
  assert.equal(failure.code, "INTERNAL_CLOUD_FUNCTION_NOT_READY");
  assert.match(failure.message, /启动失败/);
  assert.equal(failure.retryable, true);
  assert.doesNotMatch(failure.message, /html|script|检查点/);
});

test("preserves structured Agent errors and rejects malformed error fields", async () => {
  const failure = await readAgentHttpError(
    new Response(JSON.stringify({ error: "本次会话续跑次数已用完", code: "PLAN_RESUME_LIMIT" }), {
      status: 429,
    }),
  );
  assert.equal(failure.code, "PLAN_RESUME_LIMIT");
  assert.equal(failure.retryable, false);
  const malformed = await readAgentHttpError(
    new Response('{"error":{},"code":null}', { status: 502 }),
  );
  assert.equal(malformed.code, "AGENT_HTTP_502");
  assert.match(malformed.message, /HTTP 502/);
});

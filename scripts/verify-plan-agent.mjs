import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export async function verifyPlanAgent(origin = "https://auspex-ai.cn") {
  const url = new URL(origin);
  url.pathname = "/brief-reconstruction";
  const response = await fetch(url, {
    headers: { "Makers-Conversation-Id": `health_${crypto.randomUUID().slice(0, 24)}` },
    cache: "no-store",
    redirect: "error",
    // A newly promoted production worker can take over a minute to become ready.
    signal: AbortSignal.timeout(150_000),
  });
  assert.equal(response.status, 401, `Agent startup probe returned HTTP ${response.status}`);
  const result = await response.json();
  assert.equal(
    result.code,
    "TASK_TICKET_INVALID",
    "Agent did not reach its authentication handler",
  );
  console.log("Agent live startup check passed (HTTP 401, TASK_TICKET_INVALID; no model call)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await verifyPlanAgent(process.argv[2]);
}

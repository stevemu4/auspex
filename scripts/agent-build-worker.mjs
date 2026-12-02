import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";

// Bind an ephemeral loopback port only in this isolated verification process.
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function (...args) {
  if (args[0] === 9000) args[0] = { port: 0, host: "127.0.0.1" };
  return listen.apply(this, args);
};

try {
  await import("./agent/index.mjs");
  const { server } = await import("./agent/server.mjs");
  if (!server.listening) await once(server, "listening");
  const response = await fetch(`http://127.0.0.1:${server.address().port}/brief-reconstruction`, {
    headers: { "Makers-Conversation-Id": "startup_smoke_check" },
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "TASK_TICKET_INVALID");
  console.log(JSON.stringify({ agentStartup: "ok", anonymousStatus: 401 }));
  server.close();
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { signature, readTencent } from "./tencent-read.mjs";
test("TC3 matches pinned official SDK fixture across UTC boundary", () => {
  assert.equal(
    signature({
      id: "fixture-id",
      key: "fixture-key",
      body: JSON.stringify({ EnvId: "fixture-env", Modules: ["PostgreSQL"] }),
      timestamp: 1551113065,
    }),
    "TC3-HMAC-SHA256 Credential=fixture-id/2019-02-25/tcb/tc3_request, SignedHeaders=content-type;host, Signature=366d3f8bd245aee5cebf63ccc8e9e0edcf61f0fa0fd12e7640b15e1415001684",
  );
});
test("quota adapter refuses mutating APIs and sanitizes nested errors", async () => {
  await assert.rejects(readTencent("DeleteEnv", {}, {}), /UNSUPPORTED_READ_ACTION/);
  await assert.rejects(
    readTencent(
      "DescribeEnvAccountCircle",
      {},
      { TENCENT_SECRET_ID: "fixture", TENCENT_SECRET_KEY: "fixture" },
      async () => new Response('{"Response":{"Error":{"Message":"secret"}}}'),
    ),
    /^Error: QUOTA_API_FAILED$/,
  );
});

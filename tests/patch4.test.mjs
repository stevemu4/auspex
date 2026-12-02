import test from "node:test";
import assert from "node:assert/strict";
import { sessionAndPolicy } from "../lib/archive/session-policy.ts";
import { category } from "../lib/archive/telemetry.ts";
import { CloudbaseObjectStore } from "../lib/archive/cloudbase-store.ts";
test("anonymous traffic reads neither session nor policy", async () => {
  let reads = 0;
  const read = async () => ++reads;
  await assert.rejects(sessionAndPolicy(false, read, read), /UNAUTHORIZED/);
  assert.equal(reads, 0);
});
test("session and policy start together and can finish in either order", async () => {
  for (const policyFirst of [true, false]) {
    const user = Promise.withResolvers(),
      policy = Promise.withResolvers(),
      started = [];
    const result = sessionAndPolicy(
      true,
      () => {
        started.push("session");
        return user.promise;
      },
      () => {
        started.push("policy");
        return policy.promise;
      },
    );
    assert.deepEqual(started, ["session", "policy"]);
    if (policyFirst) {
      policy.resolve(3);
      await Promise.resolve();
      user.resolve(2);
    } else {
      user.resolve(2);
      await Promise.resolve();
      policy.resolve(3);
    }
    assert.deepEqual(await result, { user: 2, policy: 3 });
  }
});
test("policy errors remain observable on success and handled for failed authentication", async () => {
  const failure = () => Promise.reject(Error("policy unavailable"));
  await assert.rejects(
    sessionAndPolicy(true, async () => 1, failure),
    /policy unavailable/,
  );
  for (const read of [
    async () => null,
    async () => {
      throw Error("session unavailable");
    },
  ]) {
    await assert.rejects(sessionAndPolicy(true, read, failure), /UNAUTHORIZED|session unavailable/);
  }
  await new Promise((resolve) => setImmediate(resolve));
});
test("telemetry categories use fixed labels without copying identity segments", () => {
  for (const [key, expected] of [
    ["collection-v1/_account-profiles/private.json", "profile"],
    ["plan-jobs/private/date", "plans"],
    ["archive-v1/private/private-plans-v2/id", "plans"],
    ["collection-v1/_control/provider-usage-events/private", "model-quota"],
    ["archive-thumbnails-v2/private", "media"],
    ["operations-v1/private", "operations"],
    ["collection-v1/_control/sharing/versions", "sharing"],
    ["collection-v1/private/manual-xhs/item", "queue"],
    ["users/private", "session"],
    ["collection-v1/private/items/id", "collection-items"],
    ["collection-v1/private/runs/id", "collection-runs"],
    ["collection-v1/private/settings/id", "collection-settings"],
    ["collection-v1/_control/unknown/id", "collection-control"],
    ["collection-v1/private/unknown/id", "collection"],
    ["archive-v1/private/receipts/id", "archive-writes"],
    ["archive-v1/private/unknown/id", "archive"],
    ["secret/private", "other"],
    ["__proto__/private", "other"],
  ])
    assert.equal(category(key), expected);
});
test("directory supports old and new SQL, including ambiguous full pages and exact multiples", async () => {
  const prefix = "archive-v1/owner/index/";
  for (const limit of [200, 500])
    for (const size of [0, 199, 200, 201, 342, 499, 500, 501, 1000]) {
      const rows = Array.from({ length: size }, (_, i) => {
        const head = prefix + String(i).padStart(4, "0") + "/";
        return { head, key: head + "0001.json", brandId: "test", brandName: "Test" };
      });
      let calls = 0;
      const db = new CloudbaseObjectStore(
        {},
        { envId: "test", apiKey: "x".repeat(32), namespace: "test" },
        async (_, init) => {
          const query = JSON.parse(init.body);
          assert.equal(query.p_operation, "directory");
          calls++;
          return Response.json({
            rows: rows.filter((r) => r.head > query.p_after).slice(0, limit),
          });
        },
      );
      const result = await db.directoryRows(prefix);
      assert.deepEqual(
        result.map((r) => r.key),
        rows.map((r) => r.key),
      );
      assert.equal(
        calls,
        Math.floor(size / limit) + 1 + (limit === 500 && size % 500 === 200 ? 1 : 0),
      );
    }
});

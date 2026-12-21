import test from "node:test";
import assert from "node:assert/strict";
import { commentResults } from "../lib/archive/comment-results.ts";
test("AR-10 concurrent classifications and lost replies reuse labels without retaining comments", async () => {
  const data = new Map();
  const store = {
    get: async (k) => data.get(k),
    put: async (k, v) => {
      data.set(k, v);
      throw Error("reply lost");
    },
  };
  let count = 0;
  const call = (owner = "a", model = "m", input = ["synthetic", "other"]) =>
    commentResults(store, owner, "brand", model, input, async () => {
      count++;
      return input.map(() => ({ category: "产品", sentiment: "中性" }));
    });
  await Promise.all([call(), call(), call()]);
  await call();
  assert.equal(count, 1);
  await call("b");
  await call("a", "m2");
  await call("a", "m", ["other", "synthetic"]);
  assert.equal(count, 4);
  assert.doesNotMatch(JSON.stringify([...data]), /synthetic/);
});
test("two workers race, persistence retries and ambiguous bills stay closed", async () => {
  const worker = (await import("../lib/archive/comment-results.ts?worker2")).commentResults;
  const db = new Map();
  let calls = 0,
    lost = true;
  const store = {
    get: async (k) => db.get(k),
    put: async (k, v, once) => {
      assert.equal(once, true);
      if (db.has(k)) throw Error("conflict");
      if (Array.isArray(v) && lost) {
        lost = false;
        throw Error("offline");
      }
      db.set(k, v);
    },
  };
  const labels = [{ category: "其他", sentiment: "中性" }];
  const classify = async () => {
    calls++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return labels;
  };
  const run = (fn, task = classify, input = "a") =>
    fn(store, "owner", "account", "model", [input], task);
  const results = await Promise.allSettled([run(worker), run(commentResults)]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.deepEqual(await run(worker), labels);
  assert.equal(calls, 1);
  await assert.rejects(
    run(
      worker,
      async () => {
        throw Error("ambiguous");
      },
      "b",
    ),
    /ambiguous/,
  );
  await assert.rejects(run(commentResults, classify, "b"), /COMMENT_RESULT_PENDING/);
  assert.equal(calls, 1);
});

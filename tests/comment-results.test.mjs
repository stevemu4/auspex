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

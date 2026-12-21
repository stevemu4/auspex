import test from "node:test";
import assert from "node:assert/strict";
import { diskUsage } from "../lib/archive/disk-usage.ts";
test("AR-08 file usage and mount capacity are separate, failure hides paths", async () => {
  assert.deepEqual(await diskUsage(".", () => assert.fail()), { state: "unconfigured" });
  for (const probe of [
    () => {
      throw Error("denied /sensitive");
    },
    () => ({ blocks: 4, bsize: 1, bavail: 5 }),
  ])
    assert.deepEqual(await diskUsage("/sensitive", probe), { state: "unavailable" });
  assert.deepEqual(await diskUsage("/example", () => ({ blocks: 12, bsize: 2, bavail: 5 })), {
    state: "measured",
    total: 24,
    available: 10,
  });
  assert.equal((await diskUsage(process.cwd())).state, "measured");
});

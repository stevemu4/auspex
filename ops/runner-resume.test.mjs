import test from "node:test";
import assert from "node:assert/strict";
import { createRunner } from "./runner.cjs";
const env = { AUSPEX_SCHEDULER_ENABLED: "true", AUSPEX_COLLECTION_TOKEN: "fixture-".repeat(8) };
test("a valid cooldown resumes in the same batch; a long cooldown remains pending", async () => {
  let time = 1000000,
    calls = 0;
  const result = await createRunner({
    env,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    windowMs: 840000,
    log: () => {},
    fetchImpl: async () =>
      Response.json(
        ++calls === 1
          ? { state: "waiting", until: new Date(time + 600000).toISOString() }
          : { state: "done" },
      ),
  })();
  assert.equal(result.state, "done");
  assert.equal(calls, 2);
  const pending = await createRunner({
    env,
    now: () => time,
    sleep: () => assert.fail(),
    windowMs: 840000,
    log: () => {},
    fetchImpl: async () =>
      Response.json({ state: "cooldown", until: new Date(time + 900000).toISOString() }),
  })();
  assert.equal(pending.state, "cooldown");
});
test("scheduled terminal state uses only the state gate and makes zero collection calls", async () => {
  let calls = 0;
  const result = await createRunner({
    env: { ...env, AUSPEX_SCHEDULE_WINDOW: "true" },
    now: () => Date.parse("2026-11-05T12:10:00Z"),
    windowMs: 840000,
    log: () => {},
    fetchImpl: async (url, init) => {
      calls++;
      assert.ok(url.endsWith("/schedule"));
      assert.equal(init.method, "GET");
      return Response.json({ state: "partial", date: "2026-11-05" });
    },
  })();
  assert.equal(result.steps, 0);
  assert.equal(calls, 1);
});

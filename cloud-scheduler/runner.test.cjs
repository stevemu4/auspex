/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { createRunner, inWindow } = require("./index.js");
const env = { AUSPEX_SCHEDULER_ENABLED: "true", AUSPEX_COLLECTION_TOKEN: "fixture-".repeat(8) };
const response = (value) => new Response(JSON.stringify(value));
const make = (options) => createRunner({ env, log: () => {}, windowMs: 840000, ...options });
test("disabled and outside window do not touch network", async () => {
  assert.deepEqual(await make({ env: {}, fetchImpl: () => assert.fail() })({ enable: true }), {
    state: "disabled",
  });
  assert.deepEqual(
    await make({
      env: { ...env, AUSPEX_SCHEDULE_WINDOW: "true" },
      now: () => Date.parse("2026-11-02T00:00Z"),
      fetchImpl: () => assert.fail(),
    })(),
    { state: "outside-window" },
  );
  assert.equal(inWindow(Date.parse("2026-11-02T01:40Z")), true);
  assert.equal(inWindow(Date.parse("2026-11-02T03:30Z")), true);
  assert.equal(inWindow(Date.parse("2026-11-02T15:30Z")), false);
});
test("continues budget/source-missing steps and sanitizes all results", async () => {
  const states = ["running", "budget", "source-missing", "running", "done"];
  let calls = 0;
  const logs = [];
  const result = await make({
    log: (s) => logs.push(s),
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://auspex-ai.cn/api/collection/tick");
      assert.equal(options.redirect, "error");
      assert.equal(options.method, "POST");
      return response({
        state: states[calls++],
        message: env.AUSPEX_COLLECTION_TOKEN,
        item: "private",
      });
    },
  })({ url: "evil" });
  assert.deepEqual(result, { state: "done", steps: 5 });
  assert.ok(!logs.join("").includes("private"));
  assert.ok(!logs.join("").includes(env.AUSPEX_COLLECTION_TOKEN));
});
test("terminal, busy and future retries stop without spinning", async () => {
  for (const state of ["idle", "paused", "busy", "done", "partial", "cooldown", "waiting"]) {
    let calls = 0;
    const r = await make({
      fetchImpl: async () => {
        calls++;
        return response({ state });
      },
    })();
    assert.equal(r.state, state);
    assert.equal(calls, 1);
  }
});
test("deadline and step bounds explicitly incomplete", async () => {
  let time = 0;
  assert.equal(
    (
      await make({
        now: () => time,
        windowMs: 110000,
        fetchImpl: async () => {
          time += 20000;
          return response({ state: "running" });
        },
      })()
    ).reason,
    "TIME_LIMIT",
  );
  assert.equal(
    (await make({ maxSteps: 2, fetchImpl: async () => response({ state: "budget" }) })()).reason,
    "STEP_LIMIT",
  );
});
test("invalid credentials and configuration fail before network", async () => {
  await assert.rejects(
    make({ env: { ...env, AUSPEX_COLLECTION_TOKEN: "short" }, fetchImpl: () => assert.fail() })(),
    /COLLECTION_TOKEN_REQUIRED/,
  );
  await assert.rejects(
    make({ windowMs: 900000, fetchImpl: () => assert.fail() })(),
    /RUN_WINDOW_INVALID/,
  );
});
test("HTTP and malformed/oversize responses expose only stable codes", async () => {
  for (const status of [401, 429, 500, 503])
    await assert.rejects(
      make({ fetchImpl: async () => new Response("private", { status }) })(),
      new RegExp("HTTP_" + status),
    );
  for (const body of ["bad", '{"state":"unknown"}', "x".repeat(65537)])
    await assert.rejects(
      make({ fetchImpl: async () => new Response(body) })(),
      /TICK_FAILED|INVALID_RESPONSE|RESPONSE_TOO_LARGE/,
    );
  await assert.rejects(
    make({
      fetchImpl: async () => {
        throw Error(env.AUSPEX_COLLECTION_TOKEN);
      },
    })(),
    /^Error: TICK_FAILED$/,
  );
});
test("abort is bounded, observable and not immediately retried", async () => {
  let calls = 0;
  await assert.rejects(
    make({
      timeoutMs: 10,
      fetchImpl: async (_, o) => {
        calls++;
        return new Promise((_, reject) =>
          o.signal.addEventListener("abort", () => reject(Error("private")), { once: true }),
        );
      },
    })(),
    /TICK_TIMEOUT/,
  );
  assert.equal(calls, 1);
});
test("today budget terminal carries date and stops after one step", async () => {
  const r = await make({
    fetchImpl: async () => response({ state: "budget_reached", date: "2026-11-03" }),
  })();
  assert.equal(r.date, "2026-11-03");
  assert.equal(r.steps, 1);
});
test("normal waiting is quiet; partial alerts and current terminal heartbeat is attempted", async () => {
  const { createHandler } = require("./index.js");
  for (const state of ["waiting", "cooldown", "partial"]) {
    let sends = 0,
      beats = 0;
    await createHandler({
      run: async () => ({ state, date: "2026-11-03" }),
      heartbeat: async () => {
        beats++;
        return { state: "skipped" };
      },
      send: async () => {
        sends++;
        return { state: "sent" };
      },
      log: () => {},
    })();
    assert.equal(sends, state === "partial" ? 1 : 0);
    assert.equal(beats, 1);
  }
});
test("a schedule gate that performs no work does not repeat alerts or execution heartbeats", async () => {
  const { createHandler } = require("./index.js");
  const result = await createHandler({
    run: async () => ({ state: "partial", steps: 0 }),
    heartbeat: () => assert.fail(),
    send: () => assert.fail(),
  })();
  assert.equal(result.steps, 0);
});
test("both runners resume a short cooldown within the remaining batch and bound long waits", async () => {
  for (const create of [createRunner, require("../ops/runner.cjs").createRunner]) {
    let time = 1000000,
      calls = 0,
      sleeps = 0;
    const result = await create({
      env,
      now: () => time,
      sleep: async (ms) => {
        time += ms;
        sleeps++;
      },
      windowMs: 840000,
      log: () => {},
      fetchImpl: async () =>
        response(
          ++calls === 1
            ? { state: "waiting", until: new Date(time + 600000).toISOString() }
            : { state: "done" },
        ),
    })();
    assert.equal(result.state, "done");
    assert.equal(calls, 2);
    assert.equal(sleeps, 20);
    const long = await create({
      env,
      now: () => time,
      sleep: () => assert.fail(),
      windowMs: 840000,
      log: () => {},
      fetchImpl: async () =>
        response({ state: "cooldown", until: new Date(time + 900000).toISOString() }),
    })();
    assert.equal(long.state, "cooldown");
  }
});
test("scheduled compensation only starts a tick after the small state gate allows it", async () => {
  for (const create of [createRunner, require("../ops/runner.cjs").createRunner]) {
    const options = {
      env: { ...env, AUSPEX_SCHEDULE_WINDOW: "true" },
      now: () => Date.parse("2026-11-05T12:10:00Z"),
      windowMs: 840000,
      log: () => {},
    };
    let calls = 0;
    const complete = await create({
      ...options,
      fetchImpl: async (url, init) => {
        calls++;
        assert.ok(url.endsWith("/schedule"));
        assert.equal(init.method, "GET");
        return response({ state: "partial", date: "2026-11-05" });
      },
    })();
    assert.equal(complete.steps, 0);
    assert.equal(calls, 1);
    calls = 0;
    const resumed = await create({
      ...options,
      fetchImpl: async (url) => {
        calls++;
        return response({ state: url.endsWith("/schedule") ? "queued" : "done" });
      },
    })();
    assert.equal(resumed.state, "done");
    assert.equal(calls, 2);
  }
});

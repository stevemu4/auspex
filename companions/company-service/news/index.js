"use strict";
const ENDPOINT = "http://127.0.0.1:39763/api/collection/tick";
const STATES = new Set([
  "paused",
  "idle",
  "busy",
  "queued",
  "running",
  "done",
  "budget_reached",
  "partial",
  "budget",
  "source-missing",
  "cooldown",
  "waiting",
]);
const STEPS = new Set(["supplement", "source", "review", "analysis", "image", "apply"]);
const STOP = new Set(["paused", "idle", "busy", "done", "budget_reached", "partial"]);
async function readResult(response) {
  if (!response.body) throw Error("INVALID_RESPONSE");
  const reader = response.body.getReader(),
    chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) {
        await reader.cancel();
        throw Error("RESPONSE_TOO_LARGE");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!value || !STATES.has(value.state)) throw Error("INVALID_RESPONSE");
  return {
    state: value.state,
    ...(typeof value.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.date)
      ? { date: value.date }
      : {}),
    ...(STEPS.has(value.step) ? { step: value.step } : {}),
    ...(typeof value.until === "string" && Number.isFinite(Date.parse(value.until))
      ? { until: value.until }
      : {}),
  };
}
function inWindow(now) {
  const d = new Date(now + 8 * 3600000),
    m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return m >= 580 && m < 1410;
}
function createRunner({
  env = process.env,
  fetchImpl = globalThis.fetch,
  log = console.log,
  timeoutMs = 150000,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxSteps = 100,
  windowMs = Number(env.AUSPEX_RUN_WINDOW_MS || 110000),
} = {}) {
  return async function run() {
    if (env.AUSPEX_SCHEDULER_ENABLED !== "true") return { state: "disabled" };
    // Explicit manual workflow can opt out using its server-side environment, never event input.
    if (env.AUSPEX_SCHEDULE_WINDOW === "true" && !inWindow(now()))
      return { state: "outside-window" };
    const token = env.AUSPEX_COLLECTION_TOKEN;
    if (!token || token.length < 32 || /\s/.test(token)) throw Error("COLLECTION_TOKEN_REQUIRED");
    if (!Number.isFinite(windowMs) || windowMs < 100 || windowMs > 840000)
      throw Error("RUN_WINDOW_INVALID");
    const started = now(),
      deadline = started + windowMs;
    let steps = 0,
      last;
    if (env.AUSPEX_SCHEDULE_WINDOW === "true") {
      const response = await fetchImpl(ENDPOINT.replace("/tick", "/schedule"), {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        headers: { Authorization: "Bearer " + token },
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw Error("SCHEDULE_UNAVAILABLE");
      }
      const scheduled = await readResult(response);
      if (scheduled.state !== "queued") return { ...scheduled, steps: 0 };
    }
    while (steps < maxSteps && now() < deadline) {
      // Never launch a step if insufficient time to wait for its full timeout + bookkeeping.
      if (steps && deadline - now() < timeoutMs + 2000) break;
      const controller = new AbortController(),
        timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, deadline - now()));
      try {
        const response = await fetchImpl(ENDPOINT, {
          method: "POST",
          redirect: "error",
          signal: controller.signal,
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: "{}",
        });
        if (!response.ok) {
          await response.body?.cancel();
          throw Error("HTTP_" + response.status);
        }
        last = await readResult(response);
        steps++;
        log(
          JSON.stringify({ runner: "bounded-batch", ...last, steps, durationMs: now() - started }),
        );
        if (STOP.has(last.state)) return { ...last, steps };
        if (["waiting", "cooldown"].includes(last.state)) {
          const wake = Date.parse(last.until || "");
          if (!Number.isFinite(wake) || wake <= now() || wake + timeoutMs + 2000 >= deadline)
            return { ...last, steps };
          clearTimeout(timer);
          while (now() < wake) await sleep(Math.min(30000, wake - now()));
        }
      } catch (error) {
        const code = controller.signal.aborted
          ? "TICK_TIMEOUT"
          : /^(HTTP_[0-9]{3}|INVALID_RESPONSE|RESPONSE_TOO_LARGE)$/.test(error?.message || "")
            ? error.message
            : "TICK_FAILED";
        log(JSON.stringify({ runner: "bounded-batch", error: code, steps }));
        throw Error(code);
      } finally {
        clearTimeout(timer);
      }
    }
    // Never label time/step exhaustion as done. Stored progress is resumed by compensation.
    return {
      state: "incomplete",
      reason: steps >= maxSteps ? "STEP_LIMIT" : "TIME_LIMIT",
      steps,
      lastState: last?.state,
    };
  };
}
function createHandler({
  run = createRunner(),
  heartbeat = (result) => require("./heartbeat.cjs").heartbeat(result),
  send = (message) => require("./notify.cjs").notify(message),
  log = console.log,
  now = Date.now,
} = {}) {
  const report = async (state, reason) => {
    const at = new Date(now() + 28800000).toISOString().slice(0, 19).replace("T", " ");
    let notification = "failed";
    try {
      notification = (
        await send(
          `[AUSPEX] ${at} 北京时间 · 采集/分析 · ${state} · ${reason} · 进度已保留；查看采集管理页及下一次补偿结果`,
        )
      ).state;
    } catch {}
    log(JSON.stringify({ runner: "bounded-batch", notification, state }));
  };
  return async () => {
    try {
      const result = await run();
      if (result.steps === 0) return result;
      try {
        const h = await heartbeat(result);
        log(JSON.stringify({ runner: "bounded-batch", heartbeat: h.state }));
      } catch {
        await report("failed", "HEARTBEAT_FAILED");
      }
      if (["partial", "incomplete", "paused", "failed"].includes(result.state))
        await report(result.state, result.reason || "本批未完整完成");
      return result;
    } catch (error) {
      const code = /^[A-Z_0-9]+$/.test(error?.message || "")
        ? error.message
        : "COLLECTION_BATCH_FAILED";
      await report("failed", code);
      throw error;
    }
  };
}
exports.main_handler = createHandler();
exports.createRunner = createRunner;
exports.createHandler = createHandler;
exports.inWindow = inWindow;

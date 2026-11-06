import { createRunner } from "./runner.cjs";
// Failures are recorded by the site's observed tick and displayed in admin alerts.
// External notifications remain disconnected until explicitly configured later.
try {
  const result = await createRunner({
    env: { ...process.env, AUSPEX_SCHEDULE_WINDOW: "false" },
    windowMs: 840000,
  })();
  console.log(JSON.stringify(result));
  const bounded =
    (result.state === "incomplete" && ["TIME_LIMIT", "STEP_LIMIT"].includes(result.reason)) ||
    (["waiting", "cooldown"].includes(result.state) &&
      Number.isFinite(Date.parse(result.until || "")));
  if (!["done", "idle", "budget_reached"].includes(result.state) && !bounded) process.exitCode = 1;
} catch {
  console.error("COLLECTION_BATCH_FAILED");
  process.exitCode = 1;
}

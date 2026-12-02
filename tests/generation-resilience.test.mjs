import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the unused generic model proxy is removed", async () => {
  await assert.rejects(readFile(new URL("../app/api/chat/route.ts", import.meta.url)), {
    code: "ENOENT",
  });
});

test("ships a checkpointed long-running Agent and truthful progress UI", async () => {
  const [source, agent, config, planJobs] = await Promise.all([
    Promise.all(
      [
        "../app/reverse-brief-app.tsx",
        "../app/workbench/task-state.tsx",
        "../app/workbench/types.ts",
      ].map((name) => readFile(new URL(name, import.meta.url), "utf8")),
    ).then((parts) => parts.join("\n")),
    readFile(new URL("../agents/brief-reconstruction/index.ts", import.meta.url), "utf8"),
    readFile(new URL("../edgeone.json", import.meta.url), "utf8"),
    readFile(new URL("../app/api/plan-jobs/route.ts", import.meta.url), "utf8"),
  ]);

  assert.match(source, /role="progressbar"/);
  assert.match(source, /aria-valuenow=\{safeProgress\}/);
  assert.match(source, /进度已保存，可恢复/);
  assert.match(source, /streamPlanAgent/);
  assert.match(source, /restartPlanJob/);
  assert.match(source, /TASK_INPUT_MISMATCH/);
  assert.match(source, /restartJobId/);
  assert.match(source, /pending\?\.userMessage === userMessage/);
  assert.match(planJobs, /await hashPlanInput\(userMessage\)/);
  assert.match(planJobs, /inputHash: job\.inputHash/);
  assert.match(source, /如有检查点则从该处继续/);
  assert.match(agent, /AUSPEX_PLAN_CHECKPOINT_V1/);
  assert.match(agent, /loadCheckpoints/);
  assert.match(agent, /saveCheckpoint/);
  assert.match(agent, /event: \$\{event\}/);
  const restartBranch = planJobs.slice(
    planJobs.indexOf("if (restartJobId)"),
    planJobs.indexOf("if (resumeJobId)"),
  );
  assert.match(restartBranch, /restartPaidPlanJob/);

  assert.match(restartBranch, /consumeDailyQuota/);
  assert.equal(JSON.parse(config).agents.timeout, 1000);
  assert.match(agent, /STAGE_TIMEOUT_MS = 220_000/);
});

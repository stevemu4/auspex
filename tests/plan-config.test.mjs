import test from "node:test";
import assert from "node:assert/strict";
import { planModel, planSigningSecret } from "../shared/plan-config.ts";
import { signPlanAgentTicket, verifyPlanAgentTicket } from "../shared/agent-ticket.ts";
test("BE-12 model overrides and whitespace defaults", () => {
  assert.equal(planModel({ RBB_MODEL: " " }), "deepseek-v4-pro");
  assert.equal(planModel({ RBB_MODEL: " test-model " }), "test-model");
});
test("BE-13 company signing requires an independent key at issue and verify", async () => {
  const config = { RBB_KEY: "synthetic", AUSPEX_DATABASE_BACKEND: "company-postgres" };
  const payload = {
    version: 1,
    jobId: "job_" + "a".repeat(18),
    conversationId: "plan_" + "b".repeat(18),
    ownerId: "local-test",
    expiresAt: Date.now() + 60000,
    inputHash: "1".repeat(64),
  };
  const secret = planSigningSecret({ ...config, RBB_AGENT_SECRET: "dedicated" });
  const token = await signPlanAgentTicket(payload, secret);
  assert.deepEqual(await verifyPlanAgentTicket(token, secret), payload);
  for (const RBB_AGENT_SECRET of [undefined, "  ", " synthetic "]) {
    const denied = planSigningSecret({ ...config, RBB_AGENT_SECRET });
    assert.equal(denied, "");
    await assert.rejects(signPlanAgentTicket(payload, denied));
    assert.ok(!(await verifyPlanAgentTicket(token, denied)));
  }
  assert.ok(
    !(await verifyPlanAgentTicket(await signPlanAgentTicket(payload, "synthetic"), secret)),
  );
});

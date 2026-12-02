import assert from "node:assert/strict";
import test from "node:test";
import {
  hashPlanInput,
  signPlanAgentTicket,
  verifyPlanAgentTicket,
} from "../shared/agent-ticket.ts";

test("signs a short-lived Agent ticket bound to one job and input", async () => {
  const inputHash = await hashPlanInput("brand evidence");
  const payload = {
    version: 1,
    jobId: "job_1234567890Exampled682emn",
    conversationId: "plan_1234567890Exampled682emn",
    ownerId: "user_1234567890",
    inputHash,
    expiresAt: Date.now() + 60_000,
  };
  const token = await signPlanAgentTicket(payload, "test-secret");

  assert.deepEqual(await verifyPlanAgentTicket(token, "test-secret"), payload);
  assert.equal(await verifyPlanAgentTicket(token, "wrong-secret"), null);
  assert.equal(await verifyPlanAgentTicket(`${token.slice(0, -2)}xx`, "test-secret"), null);
});

test("rejects expired Agent tickets", async () => {
  const payload = {
    version: 1,
    jobId: "job_1234567890Exampled682emn",
    conversationId: "plan_1234567890Exampled682emn",
    ownerId: "user_1234567890",
    inputHash: await hashPlanInput("expired evidence"),
    expiresAt: Date.now() - 1,
  };
  const token = await signPlanAgentTicket(payload, "test-secret");

  assert.equal(await verifyPlanAgentTicket(token, "test-secret"), null);
});

test("normalizes boundary whitespace before hashing plan input", async () => {
  assert.equal(
    await hashPlanInput("brand evidence"),
    await hashPlanInput("\n  brand evidence  \n"),
  );
  assert.notEqual(
    await hashPlanInput("brand evidence"),
    await hashPlanInput("brand changed evidence"),
  );
});

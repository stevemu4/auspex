import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import { getStoredProviderUsage } from "../shared/provider-metering.ts";
import assert from "node:assert/strict";
import test from "node:test";

import { onRequest } from "../agents/brief-reconstruction/index.ts";
import { hashPlanInput, signPlanAgentTicket } from "../shared/agent-ticket.ts";

class MemoryAgentStore {
  messages = [];

  async getMessages() {
    return this.messages;
  }

  async appendMessage(message) {
    this.messages.push(message);
  }
}

test("brief reconstruction agent repairs malformed stage JSON, checkpoints, and resumes without repeating model calls", async () => {
  const userMessage = JSON.stringify({
    brand: "测试品牌",
    project: "2026 世界杯项目",
    evidence: ["公开信息 A", "公开信息 B"],
  });
  const inputHash = await hashPlanInput(userMessage);
  const secret = "test-agent-secret";
  const conversationId = "plan_testconversation1234";
  const ticket = await signPlanAgentTicket(
    {
      version: 1,
      jobId: "job_testjob1234567890",
      conversationId,
      ownerId: "user_test",
      inputHash,
      expiresAt: Date.now() + 60_000,
    },
    secret,
  );
  const store = new MemoryAgentStore();
  const dataStore = new MemoryLedger();
  await dataStore.setJSON("plan-jobs/user_test/job_testjob1234567890.json", {
    jobId: "job_testjob1234567890",
    ownerId: "user_test",
    conversationId,
    inputHash,
    status: "pending",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const modelOutputs = [
    { facts: [{ claim: "测试事实", confidence: "A" }], objectives: ["测试目标"] },
    { opportunity: "测试机会", strategy: "测试策略" },
    '{"activation":["未闭合的阶段草稿"',
    { activation: ["测试动作"], audit: ["测试审计"] },
    { brand: "测试品牌", project: "2026 世界杯项目", sections: [] },
  ];
  let fetchCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const output = modelOutputs[fetchCalls];
    fetchCalls += 1;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: typeof output === "string" ? output : JSON.stringify(output),
            },
          },
        ],
      }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
  };

  const makeContext = (message = userMessage) => ({
    conversation_id: conversationId,
    request: {
      body: {
        jobId: "job_testjob1234567890",
        userMessage: message,
        inputHash,
        accountId: "forged-owner",
      },
      headers: {
        authorization: `Bearer ${ticket}`,
      },
    },
    env: {
      RBB_AGENT_SECRET: secret,
      RBB_KEY: "test-model-key",
      RBB_MODEL: "deepseek-v4-pro",
      RBB_UPSTREAM: "https://example.com/v1/chat/completions",
    },
    store,
    dataStore,
  });

  try {
    const firstResponse = await onRequest(makeContext());
    assert.equal(firstResponse.status, 200);
    const firstStream = await firstResponse.text();
    assert.match(firstStream, /event: phase/);
    assert.match(firstStream, /event: checkpoint/);
    assert.match(firstStream, /event: result/);
    assert.match(firstStream, /event: done/);
    assert.equal(fetchCalls, 5);
    const metered = [...dataStore.data.entries()].filter(([key]) =>
      key.startsWith("provider-usage-events/"),
    );
    assert.equal(metered.length, 5);
    for (const [, event] of metered)
      assert.deepEqual(event.call.attribution, {
        kind: "account",
        accountId: "user_test",
        operation: "brief",
      });
    assert.equal(store.messages.length, 4);
    assert.equal(
      (await dataStore.get("plan-jobs/user_test/job_testjob1234567890.json")).status,
      "completed",
    );
    assert.equal(
      (
        await getStoredProviderUsage(
          new Date(Date.now() + 28800000).toISOString().slice(0, 10),
          dataStore,
        )
      ).deepseek.requests,
      5,
    );

    const resumedResponse = await onRequest(makeContext());
    assert.equal(resumedResponse.status, 200);
    const resumedStream = await resumedResponse.text();
    assert.match(resumedStream, /"restored":true/);
    assert.match(resumedStream, /event: result/);
    assert.equal(fetchCalls, 5);
    assert.equal(store.messages.length, 4);
    assert.equal(
      (await dataStore.get("plan-jobs/user_test/job_testjob1234567890.json")).status,
      "completed",
    );
    assert.equal(
      (
        await getStoredProviderUsage(
          new Date(Date.now() + 28800000).toISOString().slice(0, 10),
          dataStore,
        )
      ).deepseek.requests,
      5,
    );

    const whitespaceResponse = await onRequest(makeContext(`${userMessage}\n`));
    assert.equal(whitespaceResponse.status, 200);
    assert.match(await whitespaceResponse.text(), /"restored":true/);
    assert.equal(fetchCalls, 5);

    const mismatchedResponse = await onRequest(makeContext(`${userMessage}\n证据已改变`));
    assert.equal(mismatchedResponse.status, 403);
    assert.equal((await mismatchedResponse.json()).code, "TASK_INPUT_MISMATCH");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("two concurrent Agent requests with one ticket issue only one model sequence; old sessions fail closed", async () => {
  const userMessage = "concurrency evidence",
    inputHash = await hashPlanInput(userMessage),
    ownerId = "user_concurrent",
    jobId = "job_concurrent123456789",
    conversationId = "plan_concurrent1234567",
    secret = "synthetic-agent-secret";
  const dataStore = new MemoryLedger(),
    store = new MemoryAgentStore();
  await dataStore.setJSON(`plan-jobs/${ownerId}/${jobId}.json`, {
    jobId,
    ownerId,
    conversationId,
    inputHash,
    status: "pending",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const ticket = await signPlanAgentTicket(
    { version: 1, jobId, ownerId, conversationId, inputHash, expiresAt: Date.now() + 60000 },
    secret,
  );
  const context = {
    dataStore,
    store,
    conversation_id: conversationId,
    request: { body: { jobId, userMessage }, headers: { authorization: "Bearer " + ticket } },
    env: { RBB_AGENT_SECRET: secret, RBB_KEY: "synthetic", RBB_MODEL: "deepseek-flash" },
  };
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  let calls = 0;
  const old = globalThis.fetch;
  globalThis.fetch = async () => {
    calls++;
    await gate;
    return Response.json({
      usage: { prompt_tokens: 10, completion_tokens: 10 },
      choices: [{ message: { content: JSON.stringify({ sections: [] }) } }],
    });
  };
  try {
    const responses = await Promise.all([onRequest(context), onRequest(context)]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    release();
    const response = responses.find((r) => r.status === 200);
    assert.match(await response.text(), /event: result/);
    assert.equal(calls, 4);
    const key = `plan-jobs/${ownerId}/${jobId}.json`;
    const job = await dataStore.get(key);
    await dataStore.setJSON(key, { ...job, conversationId: "plan_newsession123456789" });
    const stale = await onRequest(context);
    assert.equal(stale.status, 409);
    assert.equal(calls, 4);
  } finally {
    release();
    globalThis.fetch = old;
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import { spendEnabled, saveSpendSettings } from "../shared/spend-budget.ts";
import { fetchMeteredJson } from "../shared/provider-metering.ts";
import { lockPlanJob } from "../shared/plan-execution.ts";
import { issueInvite, withInvite, verifyAccountLogin } from "../shared/account-guards.ts";
import { readAccountSecurity, changeAccountSecurity } from "../shared/account-security.ts";
import { recoverableReverse } from "../lib/archive/reverse-attempt.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { pruneExpiredSessions } from "../lib/ops/maintenance.ts";

test("missing or malformed gate flag enforces the money cap before calling the model", async () => {
  const prior = process.env.AUSPEX_SPEND_GATE_ENABLED;
  delete process.env.AUSPEX_SPEND_GATE_ENABLED;
  try {
    assert.equal(spendEnabled({}), true);
    assert.equal(spendEnabled({ AUSPEX_SPEND_GATE_ENABLED: "FALSE" }), true);
    assert.equal(spendEnabled({ AUSPEX_SPEND_GATE_ENABLED: "false" }), false);
    const store = new MemoryLedger();
    await saveSpendSettings(1, 0, store);
    let called = 0;
    await assert.rejects(
      fetchMeteredJson(
        "https://example.invalid",
        { body: JSON.stringify({ messages: [], max_tokens: 200000 }) },
        {
          provider: "deepseek",
          endpoint: "/chat/completions",
          model: "deepseek-flash",
          requestKey: "default-cap",
          startedAt: Date.now(),
        },
        store,
        async () => {
          called++;
          return Response.json({});
        },
      ),
      /GLOBAL_SPEND_CAP/,
    );
    assert.equal(called, 0);
  } finally {
    if (prior === undefined) delete process.env.AUSPEX_SPEND_GATE_ENABLED;
    else process.env.AUSPEX_SPEND_GATE_ENABLED = prior;
  }
});
test("short coordination leases recover in one minute; long-running plans retain their own lease", async () => {
  const store = new MemoryLedger();
  await lockPlanJob(store, "global-spend", "day", 1000, 60000);
  await assert.rejects(lockPlanJob(store, "global-spend", "day", 60000, 60000), /PLAN_BUSY/);
  await lockPlanJob(store, "global-spend", "day", 61001, 60000);
  await lockPlanJob(store, "person", "plan", 1000);
  await assert.rejects(lockPlanJob(store, "person", "plan", 61001), /PLAN_BUSY/);
});
test("invite is consumed before account creation and final acknowledgement failure cannot reopen it", async () => {
  const store = new MemoryLedger(),
    invite = await issueInvite(store, "reader@example.invalid");
  let calls = 0;
  const set = store.setJSON.bind(store);
  store.setJSON = async (key, value, options) => {
    if (key.startsWith("auth-control/used/") && value.status === "completed")
      throw Error("LOST_ACK");
    return set(key, value, options);
  };
  assert.equal(
    await withInvite(store, invite.code, "reader@example.invalid", async () => {
      calls++;
      assert.ok(
        [...store.data.entries()].some(
          ([key, v]) => key.startsWith("auth-control/used/") && v.status === "pending",
        ),
      );
      return "created";
    }),
    "created",
  );
  await assert.rejects(
    withInvite(store, invite.code, "reader@example.invalid", async () => {
      calls++;
    }),
    /INVITE_INVALID/,
  );
  assert.equal(calls, 1);
});
test("account failures serialize across IPs, back off, and never lock out a correct password", async () => {
  const store = new MemoryLedger(),
    delays = [];
  for (let i = 0; i < 7; i++)
    assert.equal(
      await verifyAccountLogin(
        store,
        "user@example.invalid",
        async () => false,
        Date.now(),
        async (ms) => {
          delays.push(ms);
        },
      ),
      false,
    );
  assert.deepEqual(delays, [1000, 2000]);
  assert.equal(
    await verifyAccountLogin(
      store,
      "user@example.invalid",
      async () => true,
      Date.now(),
      async () => {
        throw Error("must-not-delay-valid");
      },
    ),
    true,
  );
  let unlock;
  const first = verifyAccountLogin(
    store,
    "parallel@example.invalid",
    () =>
      new Promise((resolve) => {
        unlock = () => resolve(true);
      }),
  );
  while (!unlock) await new Promise((resolve) => setTimeout(resolve, 0));
  await assert.rejects(
    verifyAccountLogin(store, "parallel@example.invalid", async () => true),
    /AUTH_ACCOUNT_RATE_LIMIT/,
  );
  unlock();
  await first;
});
test("password revision and session revocation are atomic, preserve IDs and reject concurrent overrides", async () => {
  const store = new MemoryLedger();
  assert.equal((await readAccountSecurity(store, "user")).version, 0);
  const attempts = await Promise.allSettled([
    changeAccountSecurity(store, "user", 0, { passwordSalt: "salt-a", passwordHash: "hash-a" }),
    changeAccountSecurity(store, "user", 0, { passwordSalt: "salt-b", passwordHash: "hash-b" }),
  ]);
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
  const saved = await readAccountSecurity(store, "user");
  assert.equal(saved.version, 1);
  const revoked = await changeAccountSecurity(store, "user", 1);
  assert.equal(revoked.version, 2);
  assert.equal(revoked.passwordHash, saved.passwordHash);
  assert.equal((await readAccountSecurity(store, "another-user")).version, 0);
});
const record = () => ({
  id: "case",
  ownerId: "owner",
  brandId: "brand",
  brandName: "测试品牌",
  title: "original",
  category: "果茶",
  type: "新品",
  start: "2026-11-01",
  dateBasis: "官宣",
  merch: [],
  platforms: [],
  stage: 1,
  evidenceCount: 3,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  version: 0,
  requestId: "",
  evidence: [0, 1, 2].map((i) => ({
    id: "e" + i,
    caseId: "case",
    kind: "text",
    text: "原始事实",
    verbatim: ["原始事实"],
    source: "source",
    observedAt: "2026-11-01",
    uploadedAt: "2026-11-01",
    uploadedBy: "owner",
    sha256: "a".repeat(64),
  })),
  facts: [
    {
      id: "fact",
      caseId: "case",
      key: "产品",
      value: "原始事实",
      evidenceIds: ["e0"],
      confidence: "high",
      confirmedBy: "owner",
    },
  ],
  runs: [],
  signal: { reportPublished: false },
});
async function fixture(fn) {
  const dir = await mkdtemp(join(tmpdir(), "auspex-reverse-"));
  try {
    const repo = new BlobCaseRepository(new FileObjectStore(dir), "owner");
    const saved = await repo.save(record(), 0, "seed");
    await fn(repo, saved);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
test("paid reverse output merges into the latest case without overwriting concurrent facts", () =>
  fixture(async (repo, snapshot) => {
    let calls = 0,
      charges = 0;
    const result = await recoverableReverse(repo, snapshot, "reverse", 1, {
      model: "synthetic",
      charge: async () => {
        charges++;
        return { allowed: true };
      },
      refund: async () => {
        throw Error("must-not-refund-saved-output");
      },
      generate: async () => {
        calls++;
        await repo.save(
          {
            ...snapshot,
            title: "concurrent edit",
            facts: [...snapshot.facts, { ...snapshot.facts[0], id: "new-fact", value: "新事实" }],
          },
          1,
          "edit",
        );
        return [];
      },
    });
    assert.equal(result.title, "concurrent edit");
    assert.equal(result.facts.length, 2);
    assert.equal(result.runs.length, 1);
    assert.equal(result.runs[0].input.length, 1);
    assert.equal(calls, 1);
    assert.equal(charges, 1);
  }));
test("persistent save conflict retains output; a retry does not call or charge again", () =>
  fixture(async (repo, snapshot) => {
    const save = repo.save.bind(repo);
    let generate = 0,
      charge = 0;
    repo.save = async () => {
      throw Error("VERSION_CONFLICT");
    };
    const dependencies = {
      model: "synthetic",
      charge: async () => {
        charge++;
        return { allowed: true };
      },
      refund: async () => {
        throw Error("refund");
      },
      generate: async () => {
        generate++;
        return [];
      },
    };
    await assert.rejects(
      recoverableReverse(repo, snapshot, "retry-result", 1, dependencies),
      /REVERSE_SAVE_PENDING/,
    );
    repo.save = save;
    const result = await recoverableReverse(repo, snapshot, "retry-result", 1, dependencies);
    assert.equal(result.runs.length, 1);
    assert.equal(charge, 1);
    assert.equal(generate, 1);
    assert.equal(
      (await recoverableReverse(repo, result, "retry-result", 1, dependencies)).runs.length,
      1,
    );
  }));
test("daily session prune bounds work, advances cursor, and only deletes expired sessions", async () => {
  const store = new MemoryLedger();
  store.delete = async (key) => store.data.delete(key);
  const now = Date.now();
  for (let i = 0; i < 5; i++)
    await store.setJSON("sessions/" + i + ".json", {
      expiresAt: new Date(now + (i % 2 ? 86400000 : -1000)).toISOString(),
    });
  assert.deepEqual(await pruneExpiredSessions(store, now, 2), { checked: 2, removed: 1 });
  assert.deepEqual(await pruneExpiredSessions(store, now, 2), { checked: 2, removed: 1 });
  assert.deepEqual(await pruneExpiredSessions(store, now, 2), { checked: 1, removed: 1 });
  assert.equal((await store.list({ prefix: "sessions/" })).blobs.length, 2);
});
test("BE-04 result failure recovers output and receipt without charging twice", () =>
  fixture(async (repo, snapshot) => {
    const put = repo.store.put.bind(repo.store);
    let charges = 0,
      calls = 0;
    const run = (id) =>
      recoverableReverse(repo, snapshot, id, 1, {
        model: "test",
        charge: async () => {
          charges++;
          return { allowed: true };
        },
        refund: async () => assert.fail(),
        generate: async () => {
          calls++;
          return [];
        },
      });
    repo.store.put = async (k, v, only) => {
      if (k.includes("/reverse-attempts/") && v.status === "result") throw Error("lost");
      return put(k, v, only);
    };
    await assert.rejects(run("lost"), /lost/);
    repo.store.put = put;
    assert.equal((await run("lost")).runs[0].id, "lost");
    assert.equal((await repo.store.get(repo.root + "reverse-attempts/lost.json")).status, "result");
    assert.equal((await repo.store.get(repo.root + "receipts/lost.json")).version, 2);
    assert.deepEqual([charges, calls], [1, 1]);
    await repo.store.put(repo.root + "reverse-attempts/stale.json", {
      status: "running",
      caseId: snapshot.id,
      inputVersion: 1,
      startedAt: Date.now() - 86400000,
    });
    await assert.rejects(run("stale"), /REVERSE_RESULT_UNKNOWN/);
    assert.deepEqual([charges, calls], [1, 1]);
  }));

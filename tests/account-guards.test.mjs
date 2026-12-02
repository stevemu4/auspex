import test from "node:test";
import assert from "node:assert/strict";
import { MemoryLedger } from "./helpers/ledger-memory.mjs";
import {
  issueInvite,
  consumeInvite,
  revokeInvite,
  authRateLimit,
  clientIp,
  accountWrite,
  assertHistorySize,
  jsonBytes,
} from "../shared/account-guards.ts";
import { createAtomicStore } from "../shared/atomic-blob-store.ts";
function setup() {
  const blob = new MemoryLedger();
  blob.setJSON = async (k, v) => blob.data.set(k, v);
  const rows = new Map();
  return createAtomicStore(blob, {
    get: async (k) => rows.get(k) ?? null,
    list: async (p) => [...rows.keys()].filter((k) => k.startsWith(p)),
    put: async (k, v, once) => {
      if (once && rows.has(k)) throw Error("PRECONDITION_FAILED");
      rows.set(k, structuredClone(v));
    },
  });
}
const request = (ip) =>
  new Request("https://auspex-ai.cn/api/auth/login", { headers: { "eo-connecting-ip": ip } });
test("invite bound to email, only digest persisted, exactly one concurrent consumption", async () => {
  const store = setup(),
    i = await issueInvite(store, "reader@example.invalid");
  assert.equal(i.code.length, 32);
  const record = await store.get(`auth-control/invites/${i.id}.json`);
  assert.equal(JSON.stringify(record).includes(i.code), false);
  await assert.rejects(consumeInvite(store, i.code, "other@example.invalid"), /INVALID/);
  const r = await Promise.allSettled(
    Array.from({ length: 10 }, () => consumeInvite(store, i.code, "reader@example.invalid")),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  await assert.rejects(consumeInvite(store, i.code, "reader@example.invalid"));
});
test("expired or revoked invites cannot register", async () => {
  const store = setup(),
    email = "reader@example.invalid";
  const expired = await issueInvite(store, email, 1, 0);
  await assert.rejects(consumeInvite(store, expired.code, email, 86400_000), /INVALID/);
  const i = await issueInvite(store, email);
  await revokeInvite(store, i.id);
  await assert.rejects(consumeInvite(store, i.code, email), /INVALID/);
});
test("registration limit is five per IP across workers, a new network remains usable", async () => {
  const store = setup(),
    now = Date.parse("2026-11-03T00:01Z");
  const r = await Promise.allSettled(
    Array.from({ length: 12 }, () => authRateLimit(store, request("192.0.2.1"), "register", now)),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 5);
  await authRateLimit(store, request("192.0.2.2"), "register", now);
  await authRateLimit(store, request("192.0.2.1"), "register", now + 900_000);
});
test("login is limited independently from registration", async () => {
  const store = setup();
  for (let i = 0; i < 30; i++) await authRateLimit(store, request("192.0.2.1"), "login", 1000);
  await assert.rejects(authRateLimit(store, request("192.0.2.1"), "login", 1000), /RATE_LIMIT/);
  await authRateLimit(store, request("192.0.2.1"), "register", 1000);
});
test("missing trusted IP fails closed; client XFF does not become identity; IPv6 canonicalized", () => {
  assert.throws(
    () => clientIp(new Request("https://x.invalid", { headers: { "x-forwarded-for": "1.1.1.1" } })),
    /UNAVAILABLE/,
  );
  assert.throws(() => clientIp(request("1.1.1.1, 2.2.2.2")), /UNAVAILABLE/);
  assert.equal(clientIp(request("2001:0db8:0:0:0:0:0:1")), clientIp(request("2001:db8::1")));
});
test("history byte cap counts UTF-8 and allows exact boundary", () => {
  assert.equal(jsonBytes(["茶"]), 7);
  assertHistorySize("x".repeat(4_999_998));
  assert.throws(() => assertHistorySize("x".repeat(4_999_999)), /HISTORY_CAP/);
  assert.throws(() => assertHistorySize("茶".repeat(1_666_667)), /HISTORY_CAP/);
});
test("history mutation lock prevents concurrent read-merge-write and can recover after failure", async () => {
  const store = setup();
  let commits = 0,
    enter,
    leave;
  const entered = new Promise((r) => (enter = r)),
    held = new Promise((r) => (leave = r));
  const first = accountWrite(store, "owner", "history", async () => {
    commits++;
    enter();
    await held;
  });
  await entered;
  const r = await Promise.allSettled(
    Array.from({ length: 11 }, () =>
      accountWrite(store, "owner", "history", async () => {
        commits++;
      }),
    ),
  );
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 0);
  leave();
  await first;
  assert.equal(commits, 1);
  await assert.rejects(
    accountWrite(store, "owner", "history", async () => {
      throw Error("simulated failure");
    }),
  );
  await accountWrite(store, "owner", "history", async () => {
    commits++;
  });
  assert.equal(commits, 2);
});
test("storage outage refuses authentication before accepting credentials", async () => {
  const store = {
    setJSON: async () => {
      throw Error("offline");
    },
  };
  await assert.rejects(authRateLimit(store, request("192.0.2.1"), "login"), /offline/);
});

test("ambiguous account creation failure consumes the reserved invitation", async () => {
  const { withInvite } = await import("../shared/account-guards.ts");
  const store = new MemoryLedger();
  const invite = await issueInvite(store, "retry@example.invalid");
  await assert.rejects(
    withInvite(store, invite.code, "retry@example.invalid", async () => {
      throw Error("TEMPORARY");
    }),
    /TEMPORARY/,
  );
  await assert.rejects(
    withInvite(store, invite.code, "retry@example.invalid", async () => true),
    /INVITE_INVALID/,
  );
});

import assert from "node:assert/strict";
import test from "node:test";
import { studioEstimate, readRates, emptyRates } from "../lib/studio/pricing.ts";
import { saveProfile, loadProfile } from "../lib/account/profile.ts";
import { changeAccountSecurity, readAccountSecurity } from "../shared/account-security.ts";

test("studio estimates distinguish measured zero, absent rates, and a per-image charge", () => {
  const cfg = {
    baseUrl: "https://example.invalid",
    sol: "alpha",
    astra: "beta",
    rates: readRates({ ...emptyRates, solInput: 2, solOutput: 8, image: 1.2 }),
  };
  assert.equal(studioEstimate(cfg, "alpha", 1000, 250, 1), 1204000000);
  assert.equal(studioEstimate(cfg, "alpha", 0, 0, 0), 0);
  assert.equal(studioEstimate(cfg, "alpha", null, null, 1), null);
  assert.equal(studioEstimate(cfg, "other", 1, 2, 0), null);
  assert.equal(studioEstimate(cfg, "beta", 1, 2, 0), null);
  assert.equal(
    studioEstimate({ ...cfg, rates: { ...cfg.rates, image: null } }, "alpha", 1, 2, 1),
    null,
  );
  assert.throws(() => readRates({ ...emptyRates, image: -1 }), /INVALID_FIELDS/);
});
test("profiles isolate owners and reject stale saves", async () => {
  const map = new Map();
  const store = {
    get: async (k) => map.get(k),
    list: async (prefix) => [...map.keys()].filter((k) => k.startsWith(prefix)),
    put: async (k, v) => {
      if (map.has(k)) throw Error();
      map.set(k, v);
    },
  };
  const profile = { nickname: "昵称", avatar: "", version: 0 };
  await Promise.all([
    saveProfile(store, "a", profile),
    saveProfile(store, "b", { ...profile, nickname: "乙" }),
  ]);
  await assert.rejects(saveProfile(store, "a", profile), /VERSION_CONFLICT/);
  assert.equal((await loadProfile(store, "b")).nickname, "乙");
  assert.equal((await loadProfile(store, "a")).version, 1);
  await assert.rejects(
    saveProfile(store, "a", { ...profile, avatar: "https://example.invalid/avatar" }),
    /INVALID_FIELDS/,
  );
});
test("suspend, revoke and restore retain credentials and invalidate earlier revisions", async () => {
  const entries = new Map();
  const store = {
    latest: async (prefix) => [...entries].filter(([key]) => key.startsWith(prefix)).at(-1)?.[1],
    setJSON: async (k, v) => {
      if (entries.has(k)) throw Error();
      entries.set(k, v);
    },
  };
  await changeAccountSecurity(store, "a", 0, { passwordHash: "test", passwordSalt: "salt" });
  await changeAccountSecurity(store, "a", 1, undefined, true);
  await assert.rejects(
    changeAccountSecurity(store, "a", 1, undefined, false),
    /ACCOUNT_SECURITY_CHANGED/,
  );
  assert.equal((await changeAccountSecurity(store, "a", 2)).disabled, true);
  await changeAccountSecurity(store, "a", 3, undefined, false);
  const value = await readAccountSecurity(store, "a");
  assert.equal(value.disabled, false);
  assert.equal(value.version, 4);
  assert.equal(value.passwordHash, "test");
});

import assert from "node:assert/strict";
import test from "node:test";
import { saveProfile, loadProfile } from "../lib/account/profile.ts";
import { changeAccountSecurity, readAccountSecurity } from "../shared/account-security.ts";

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

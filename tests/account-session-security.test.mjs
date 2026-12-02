import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

test("real session implementation rejects revoked and expired sessions, including a revocation during login", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-session-"));
  try {
    const source = await fs.readFile(new URL("../app/app-auth.ts", import.meta.url), "utf8");
    await fs.writeFile(
      path.join(dir, "auth.ts"),
      source
        .replaceAll('"../shared/atomic-blob-store"', '"./boundary.mjs"')
        .replaceAll('"../shared/account-security"', '"./boundary.mjs"')
        .replaceAll('"next/headers"', '"./boundary.mjs"')
        .replaceAll('"./platform-storage"', '"./boundary.mjs"'),
    );
    await fs.writeFile(
      path.join(dir, "boundary.mjs"),
      `
   export const state={version:0,cookie:"",sessions:new Map(),revokeOnWrite:false,unavailable:false};
   export const atomicBlobStore=()=>({});
   export const readAccountSecurity=async()=>{if(state.unavailable)throw Error("DATABASE_UNAVAILABLE");return {version:state.version,disabled:state.disabled};};
   export const cookies=async()=>({get:()=>state.cookie?{value:state.cookie}:undefined,set:(name,value)=>{state.cookie=value;}});
   export const getStoredSession=async key=>state.sessions.get(key)||null;
   export const putStoredSession=async row=>{state.sessions.set(row.tokenHash,row);if(state.revokeOnWrite)state.version++;};
   export const deleteStoredSession=async key=>state.sessions.delete(key);
  `,
    );
    const auth = await import(pathToFileURL(path.join(dir, "auth.ts")));
    const { state } = await import(pathToFileURL(path.join(dir, "boundary.mjs")));
    const user = { id: "fixture-user", email: "fixture@example.invalid", displayName: "fixture" };
    await auth.createSession(user, 0);
    assert.deepEqual(await auth.getCurrentUser(), user);
    const oldToken = state.cookie;
    state.version = 1;
    assert.equal(await auth.getCurrentUser(), null);
    assert.equal(state.sessions.size, 0);
    await assert.rejects(auth.createSession(user, 0), /ACCOUNT_SECURITY_CHANGED/);
    await auth.createSession(user, 1);
    assert.notEqual(state.cookie, oldToken);
    assert.deepEqual(await auth.getCurrentUser(), user);
    state.disabled = true;
    assert.equal(await auth.getCurrentUser(), null);
    await assert.rejects(auth.createSession(user, 1), /ACCOUNT_SECURITY_CHANGED/);
    state.disabled = false;
    await auth.createSession(user, 1);
    state.unavailable = true;
    await assert.rejects(auth.getCurrentUser(), /DATABASE_UNAVAILABLE/);
    state.unavailable = false;
    const row = [...state.sessions.values()][0];
    row.expiresAt = new Date(Date.now() - 1).toISOString();
    assert.equal(await auth.getCurrentUser(), null);
    assert.equal(state.sessions.size, 0);
    state.cookie = "";
    state.revokeOnWrite = true;
    await assert.rejects(auth.createSession(user, 1), /ACCOUNT_SECURITY_CHANGED/);
    assert.equal(state.cookie, "");
    assert.equal(state.sessions.size, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

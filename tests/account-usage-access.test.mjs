import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
test("usage API checks administrator access before any ledger read and rejects forged account/range parameters", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auspex-account-usage-"));
  try {
    let source = await readFile(
      new URL("../app/api/admin/account-usage/route.ts", import.meta.url),
      "utf8",
    );
    source = source.replace(
      /from "(?:\.\.\/\.\.\/\.\.\/(?:app-auth|admin-auth|platform-storage)|\.\.\/\.\.\/\.\.\/\.\.\/shared\/account-usage)"/g,
      'from "./boundary.mjs"',
    );
    await writeFile(join(dir, "route.ts"), source);
    await writeFile(
      join(dir, "boundary.mjs"),
      `export const state={user:null,admin:false,reads:0,fail:false};export const getCurrentUser=async()=>state.user;export const isAdminEmail=async()=>state.admin;export const listStoredUsers=async()=>[{id:'a',email:'a@example.invalid'}];export const readAccountUsage=async(ids,options)=>{state.reads++;if(state.fail)throw Error('db credentials must not leak');return {ids,options};};`,
    );
    const { state } = await import(pathToFileURL(join(dir, "boundary.mjs")));
    const { GET } = await import(pathToFileURL(join(dir, "route.ts")));
    const req = (query = "") =>
      new Request("https://example.invalid/api/admin/account-usage" + query);
    assert.equal((await GET(req())).status, 401);
    state.user = { id: "b", email: "member@example.invalid" };
    assert.equal((await GET(req())).status, 403);
    assert.equal(state.reads, 0);
    state.admin = true;
    assert.equal((await GET(req("?days=365"))).status, 400);
    assert.equal((await GET(req("?accountId=other"))).status, 404);
    assert.equal((await GET(req("?page=0"))).status, 400);
    assert.equal(state.reads, 0);
    const ok = await GET(req("?days=30&accountId=a&page=2"));
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "private, no-store");
    assert.deepEqual((await ok.json()).options, { days: 30, accountId: "a", page: 2 });
    state.fail = true;
    const failed = await GET(req());
    assert.equal(failed.status, 503);
    assert.doesNotMatch(await failed.text(), /credentials/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

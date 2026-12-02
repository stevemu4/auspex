import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

test("public registration rejects reserved admin email even with a shared invite; ordinary registration requires a valid invitation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auspex-registration-"));
  const previous = process.env.RBB_ADMIN_EMAILS;
  process.env.RBB_ADMIN_EMAILS = "reserved-admin@example.invalid";
  try {
    const source = await readFile(
      new URL("../app/api/auth/register/route.ts", import.meta.url),
      "utf8",
    );
    const transformed = source
      .replace('"../guard"', '"./boundary.mjs"')
      .replace('"../../../../shared/account-guards"', '"./boundary.mjs"')
      .replace('"../../../../shared/atomic-blob-store"', '"./boundary.mjs"')
      .replace('"next/server"', '"./boundary.mjs"')
      .replace('"../../../app-auth"', '"./boundary.mjs"')
      .replace('"../../../platform-storage"', '"./boundary.mjs"')
      .replace(
        '"../../../admin-auth"',
        JSON.stringify(new URL("../app/admin-auth.ts", import.meta.url).href),
      );
    await writeFile(join(dir, "route.ts"), transformed);
    await writeFile(
      join(dir, "boundary.mjs"),
      `
      export {withInvite} from '${new URL("../shared/account-guards.ts", import.meta.url).href}';
      import {issueInvite} from '${new URL("../shared/account-guards.ts", import.meta.url).href}';
      import {MemoryLedger} from '${new URL("./helpers/ledger-memory.mjs", import.meta.url).href}';
      const store=new MemoryLedger();
      export const invitation=await issueInvite(store,'ordinary@example.invalid');
      export const adminInvite=await issueInvite(store,'reserved-admin@example.invalid');
      export const atomicBlobStore=()=>store;
      export const guardedAuthBody=request=>request.json();
      export const authError=e=>({status:e.message==='INVITE_INVALID'?403:503});
      export const calls = { reads: 0, writes: 0, sessions: 0 };
      export const NextResponse = { json: (body, options) => ({ body, status: options.status }) };
      export const normalizeEmail = s => s.trim().toLowerCase();
      export const isValidEmail = s => s.includes('@');
      export const isValidPassword = s => s.length >= 8;
      export const createPasswordSalt = () => 'synthetic-salt';
      export const hashPassword = async () => 'synthetic-hash';
      export const createSession = async () => { calls.sessions++; };
      export const getStoredUser = async () => { calls.reads++; return null; };
      export const createStoredUser = async () => { calls.writes++; return true; };
    `,
    );
    const { POST } = await import(pathToFileURL(join(dir, "route.ts")));
    const { calls, invitation, adminInvite } = await import(
      pathToFileURL(join(dir, "boundary.mjs"))
    );
    const request = (email, inviteCode = "") =>
      new Request("https://example.invalid/register", {
        method: "POST",
        body: JSON.stringify({ email, password: "synthetic-pass", inviteCode }),
      });
    const denied = await POST(request(" RESERVED-ADMIN@example.invalid "));
    assert.equal(denied.status, 403);
    assert.equal(
      (await POST(request("reserved-admin@example.invalid", adminInvite.code))).status,
      403,
    );
    assert.deepEqual(calls, { reads: 0, writes: 0, sessions: 0 });
    assert.equal((await POST(request("ordinary@example.invalid"))).status, 403);
    assert.equal(calls.writes, 0);
    assert.equal((await POST(request("ordinary@example.invalid", invitation.code))).status, 201);
    assert.deepEqual(calls, { reads: 0, writes: 1, sessions: 1 });
  } finally {
    if (previous === undefined) delete process.env.RBB_ADMIN_EMAILS;
    else process.env.RBB_ADMIN_EMAILS = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

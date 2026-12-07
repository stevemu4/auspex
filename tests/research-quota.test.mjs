import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

test("research checks quota before paid search and refunds the exact reservation on search failure", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auspex-research-"));
  try {
    const source = await readFile(new URL("../app/api/research/route.ts", import.meta.url), "utf8");
    const transformed = source.replace(
      /from "(?:next\/server|\.\.\/\.\.\/app-auth|\.\.\/model-service|\.\/search-provider|\.\.\/\.\.\/temporal-facts)"/g,
      'from "./boundary.mjs"',
    );
    await writeFile(join(dir, "route.ts"), transformed);
    await writeFile(
      join(dir, "boundary.mjs"),
      `
      export const state = { allowed: false, searchCalls: 0, refunds: [], quota: null, fail: false };
      export const NextResponse = { json: (body, options = {}) => ({ body, status: options.status || 200 }) };
      export const getCurrentUser = async () => ({ id: 'synthetic-user' });
      export const consumeDailyQuota = async () => state.quota = { allowed: state.allowed, limit: 20, remaining: 19, usageDate: '2026-09-20', reservation: { sequence: 9, id: 'test-reservation' } };
      export const refundDailyQuota = async (owner, quota) => { state.refunds.push({ owner, quota }); };
      export const searchResearchWeb = () => { throw Error("unexpected search transport"); };
      export const collectPublicResearch = async () => { state.searchCalls++; if (state.fail) throw new Error('search unavailable'); return { provider: 'test', sources: [], warnings: [] }; };
      export const deriveTemporalContext = () => ({});
      export const normalizeTimelineYear = text => text;
      export const callFixedModel = () => { throw new Error('must not call model'); };
    `,
    );
    const { POST } = await import(pathToFileURL(join(dir, "route.ts")));
    const { state } = await import(pathToFileURL(join(dir, "boundary.mjs")));
    const request = () =>
      new Request("https://example.invalid/research", {
        method: "POST",
        body: JSON.stringify({ brand: "test", project: "test" }),
      });
    assert.equal((await POST(request())).status, 429);
    assert.equal(state.searchCalls, 0);
    assert.equal(state.refunds.length, 0);
    state.allowed = true;
    state.fail = true;
    assert.equal((await POST(request())).status, 502);
    assert.equal(state.searchCalls, 1);
    assert.equal(state.refunds.length, 1);
    assert.equal(state.refunds[0].owner, "synthetic-user");
    assert.equal(state.refunds[0].quota, state.quota);
    state.fail = false;
    assert.equal((await POST(request())).status, 502);
    assert.equal(state.refunds.length, 2);
    assert.equal(state.refunds[1].quota, state.quota);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

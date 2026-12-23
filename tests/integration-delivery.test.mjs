import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../companions/xhs-watch/src/store.ts";
import { collectCycle } from "../companions/xhs-watch/src/opencli-cycle.ts";
import { pushNotes } from "../companions/xhs-watch/src/push.ts";
function fixture() {
  const store = new Store(":memory:"),
    sent = [];
  for (const id of ["a", "b"])
    store.markSeen(id, "sample", "brand", "url", "title", "pending", "2026-12-01");
  const cycle = (code) =>
    collectCycle({
      store,
      capture: false,
      push: (notes) =>
        pushNotes(notes, {
          target: "auspex",
          url: "https://example.invalid/",
          token: "mock",
          timeScale: 0,
          fetchImpl: async (_url, opts) => {
            const { noteId } = JSON.parse(opts.body);
            sent.push(noteId);
            return code !== 200
              ? new Response("", { status: code })
              : Response.json({ noteId, ok: true, jobId: "xhs-" + noteId, status: "accepted" });
          },
        }),
    });
  return { store, sent, cycle };
}
test("outage never consumes an unsent record and recovers after five rounds", async () => {
  const { cycle, store, sent } = fixture();
  try {
    for (let i = 0; i < 5; i++) assert.equal((await cycle(503)).pending, 2);
    assert.deepEqual(sent, Array(5).fill("a"));
    assert.equal(store.quarantinedPushes().length, 0);
    assert.equal((await cycle(200)).pushed, 2);
    assert.equal(store.toPush().length, 0);
  } finally {
    store.close();
  }
});
test("permanent rejects are counted, surfaced and individually recoverable", async () => {
  const { cycle, store } = fixture();
  try {
    for (let i = 0; i < 5; i++) await cycle(400);
    const blocked = await cycle(200);
    assert.equal(blocked.pending, 2);
    assert.equal(blocked.quarantined, 2);
    assert.equal(blocked.error, "PUSH_INCOMPLETE");
    assert.equal(store.requeuePush("a"), true);
    assert.equal(store.requeuePush("a"), false);
    assert.equal((await cycle(200)).pushed, 1);
    assert.equal(store.quarantinedPushes().length, 1);
  } finally {
    store.close();
  }
});

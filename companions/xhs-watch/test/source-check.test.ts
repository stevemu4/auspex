import test from "node:test";
import assert from "node:assert/strict";
import { Store, type NoteRecord } from "../src/store.ts";
import { verifiedBatch, profile } from "../src/source-check.ts";
import { windowCounts } from "../src/trend-store.ts";
test("CO07 held legacy outbox, author drift and replaced body invalidate proof", () => {
  const store = new Store(":memory:");
  try {
    const id = "a".repeat(24),
      account = {
        profileUrl: "https://www.xiaohongshu.com/user/profile/" + id,
        entityId: "linlee",
        brand: "林里",
      };
    const note: NoteRecord = {
      noteId: "b".repeat(24),
      account: account.entityId,
      brand: account.brand,
      url: "sample",
      title: "test",
      body: "test",
      tags: [],
      images: [],
      publishedRaw: "",
      publishedAt: "2026-12-10T01:00:00Z",
      precision: "exact",
      likes: 1,
      collects: 0,
      comments: 0,
      firstSeenAt: "2026-12-10T01:01:00Z",
      pushedAt: null,
      pushStatus: "pending",
    };
    const count = () => verifiedBatch(store.db, store.toPush(), [account]).length;
    store.saveNote(note);
    assert.equal(count(), 0);
    store.saveNote({ ...note, verifiedProfile: id });
    assert.equal(count(), 1);
    assert.equal(
      verifiedBatch(store.db, store.toPush(), [
        { ...account, profileUrl: account.profileUrl.replace(id, "c".repeat(24)) },
      ]).length,
      0,
    );
    assert.equal(profile("https://example.com/user/profile/" + id), undefined);
    store.saveNote({ ...note, body: "changed" });
    assert.equal(count(), 0);
    assert.equal(store.toPush().length, 1);
    assert.deepEqual({ ...windowCounts(store.db, "2026-12-13T02:00:00Z") }, { due: 1, missed: 1 });
    store.db
      .prepare("INSERT INTO note_snapshots VALUES(?,?,?,?,?,?)")
      .run(note.noteId, 72, "2026-12-13T02:00:00Z", 0, 0, 0);
    assert.deepEqual({ ...windowCounts(store.db, "2026-12-13T03:00:00Z") }, { due: 0, missed: 1 });
  } finally {
    store.close();
  }
});

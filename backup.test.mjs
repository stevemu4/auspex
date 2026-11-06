import { test } from "node:test";
import assert from "node:assert/strict";
import { seal, unseal, retention, safeKey, fullList, pool } from "./backup-core.mjs";
test("authenticated encryption roundtrip, corruption and wrong key rejected", () => {
  const key = Buffer.alloc(32, 7),
    body = Buffer.from("private credentials and binary\0");
  const encrypted = seal(body, key);
  assert.ok(!encrypted.includes(body));
  assert.deepEqual(unseal(encrypted, key), body);
  assert.throws(() => unseal(encrypted, Buffer.alloc(32, 8)));
  encrypted[encrypted.length - 1] ^= 1;
  assert.throws(() => unseal(encrypted, key));
});
test("all pages included; repeated cursors rejected", async () => {
  let n = 0;
  assert.equal(
    (
      await fullList({
        list: async () =>
          ++n === 1 ? { blobs: [{ key: "a" }], cursor: "next" } : { blobs: [{ key: "b" }] },
      })
    ).length,
    2,
  );
  await assert.rejects(
    fullList({ list: async () => ({ blobs: [], cursor: "same" }) }),
    /PAGINATION_LOOP/,
  );
});
test("restore keys cannot escape target", () => {
  for (const s of ["../x", "/x", "a/../../x", "a\\b", "a//b"]) assert.throws(() => safeKey(s));
  assert.equal(safeKey("archive-v1/owner/cases/a.json"), "archive-v1/owner/cases/a.json");
});
test("retains 7 daily and 4 weekly, never selects newest", () => {
  const m = Array.from({ length: 40 }, (_, i) => ({
    root: "backup-" + i,
    at: new Date(Date.UTC(2026, 9, 1 + i)).toISOString(),
  }));
  const expired = retention(m),
    kept = m.filter((x) => !expired.includes(x));
  for (let i = 33; i < 40; i++) assert.ok(kept.includes(m[i]));
  assert.ok(kept.length >= 9);
  assert.ok(kept.includes(m[39]));
});
test("afternoon catch-up and next morning belong to different Shanghai backup dates", () => {
  const afternoon = { root: "day-3", at: "2026-11-03T05:20:00Z" },
    nextMorning = { root: "day-4", at: "2026-11-03T19:20:00Z" };
  assert.deepEqual(retention([afternoon, nextMorning]), []);
  const sameDayLater = { root: "day-4-later", at: "2026-11-04T05:20:00Z" };
  assert.deepEqual(retention([afternoon, nextMorning, sameDayLater]), [nextMorning]);
});

test("backup workers bound concurrent reads and await every item", async () => {
  for (const concurrency of [4, 8]) {
    let active = 0,
      peak = 0;
    const done = [];
    await pool(
      Array.from({ length: 17 }, (_, i) => i),
      async (i) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        done.push(i);
        active--;
      },
      concurrency,
    );
    assert.equal(peak, concurrency);
    assert.equal(new Set(done).size, 17);
    assert.equal(active, 0);
  }
});

test("temporary transfer failure retries; integrity failure never retries", async () => {
  const { retryTransient } = await import("./backup-core.mjs");
  let calls = 0;
  const delays = [];
  assert.equal(
    await retryTransient(
      async () => {
        if (++calls < 3) throw Error("COS returned 503: unavailable");
        return 7;
      },
      async (n) => delays.push(n),
    ),
    7,
  );
  assert.equal(calls, 3);
  assert.deepEqual(delays, [1000, 2000]);
  calls = 0;
  await assert.rejects(
    () =>
      retryTransient(
        async () => {
          calls++;
          throw Error("BACKUP_VERIFY_FAILED");
        },
        async () => {},
      ),
    /BACKUP_VERIFY_FAILED/,
  );
  assert.equal(calls, 1);
});

test("real SDK prefixed transient errors retry and forbidden errors fail immediately", async () => {
  const { retryTransient } = await import("./backup-core.mjs");
  let calls = 0;
  assert.equal(
    await retryTransient(
      async () => {
        if (++calls < 2) throw Error("PagesBlob: COS returned 503: private diagnostics");
        return true;
      },
      async () => {},
    ),
    true,
  );
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(() =>
    retryTransient(
      async () => {
        calls++;
        throw Error("PagesBlob: COS returned 403: denied");
      },
      async () => {},
    ),
  );
  assert.equal(calls, 1);
});
test("list retries one transient page without losing or duplicating objects", async () => {
  let n = 0;
  const cursors = [];
  const list = await fullList({
    list: async ({ cursor }) => {
      cursors.push(cursor);
      if (++n === 2) throw Error("PagesBlob: COS returned 503: unavailable");
      return cursor ? { blobs: [{ key: "b" }] } : { blobs: [{ key: "a" }], cursor: "next" };
    },
  });
  assert.deepEqual(
    list.map((x) => x.key),
    ["a", "b"],
  );
  assert.deepEqual(cursors, [undefined, "next", "next"]);
});

test("v1 restore references stay compatible; v2 cannot reference outside backup roots", async () => {
  const { entryObjectKey, validateManifest } = await import("./backup-core.mjs");
  const root = "backups-v1/2026-11-02/11111111-1111-1111-1111-111111111111";
  const entry = {
    kind: "blob",
    key: "private/file.json",
    object: "000001.enc",
    sha256: "a".repeat(64),
    bytes: 7,
  };
  const v1 = { format: 1, root, at: "2026-11-02T00:00:00Z", entries: [entry] };
  assert.equal(entryObjectKey(validateManifest(v1), entry), root + "/000001.enc");
  const v2 = {
    ...v1,
    format: 2,
    managedRoots: [root],
    entries: [{ ...entry, ref: root + "/000001.enc" }],
  };
  validateManifest(v2);
  for (const ref of ["../auspex-data/file", "backups-v1/../../file", root + "/manifest.enc"])
    assert.throws(
      () => validateManifest({ ...v2, entries: [{ ...entry, ref }] }),
      /INVALID_MANIFEST_REFERENCE/,
    );
});
test("retention preserves shared ciphertext and never deletes incomplete uploads", async () => {
  const { retentionObjects } = await import("./backup-core.mjs");
  const root = (i) =>
    "backups-v1/2026-10-" +
    String(i + 1).padStart(2, "0") +
    "/" +
    String(i + 1).padStart(8, "0") +
    "-1111-1111-1111-111111111111";
  const shared = root(0) + "/000001.enc";
  const manifests = Array.from({ length: 30 }, (_, i) => ({
    format: 2,
    root: root(i),
    at: new Date(Date.UTC(2026, 9, i + 1)).toISOString(),
    managedRoots: [root(0)],
    entries: [{ kind: "blob", key: "image.png", ref: shared, sha256: "a".repeat(64), bytes: 9 }],
  }));
  const incomplete = "backups-v1/2026-11-02/99999999-9999-9999-9999-999999999999/000001.enc";
  const obsolete = root(0) + "/000002.enc";
  const listing = [
    ...manifests.map((m) => ({ key: m.root + "/manifest.enc" })),
    { key: shared },
    { key: obsolete },
    { key: incomplete },
  ];
  const deletions = retentionObjects(manifests, listing);
  assert.ok(deletions.includes(obsolete));
  assert.ok(!deletions.includes(shared));
  assert.ok(!deletions.includes(incomplete));
  assert.ok(!deletions.includes(root(29) + "/manifest.enc"));
  assert.ok(deletions.includes(root(0) + "/manifest.enc"));
});

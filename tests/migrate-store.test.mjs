import test from "node:test";
import assert from "node:assert/strict";
import { copyArchiveObjects } from "../lib/archive/migrate-store.ts";
class Store {
  data = new Map();
  writes = 0;
  fail = false;
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async put(k, v, only) {
    if (only && this.data.has(k)) throw Error("EXISTS");
    this.data.set(k, structuredClone(v));
    this.writes++;
    if (this.fail) {
      this.fail = false;
      throw Error("LOST_RESPONSE");
    }
  }
}
test("migration preserves every version and excludes images and private plan snapshots", async () => {
  const s = new Store(),
    t = new Store();
  for (const [k, v] of [
    ["archive-v1/u/cases/a/versions/0000000001.json", { a: 1 }],
    ["archive-v1/u/cases/a/versions/0000000002.json", { a: 2 }],
    ["archive-v1/u/plans/private.json", { secret: true }],
    ["archive-v1/u/images/a/p.png", "binary"],
  ])
    await s.put(k, v);
  assert.equal((await copyArchiveObjects(s, t)).total, 2);
  assert.equal(t.writes, 0);
  t.fail = true;
  assert.equal((await copyArchiveObjects(s, t, true)).total, 2);
  assert.equal(t.writes, 2);
  assert.equal((await copyArchiveObjects(s, t, true)).copied, 0);
  assert.equal(t.data.size, 2);
});
test("migration preflight refuses conflicts before writing any object", async () => {
  const s = new Store(),
    t = new Store();
  await s.put("archive-v1/u/a.json", { v: 1 });
  await s.put("archive-v1/u/z.json", { v: 1 });
  await t.put("archive-v1/u/z.json", { v: 2 });
  await assert.rejects(copyArchiveObjects(s, t, true), /TARGET_CONFLICT/);
  assert.equal(t.writes, 1);
  assert.equal(await t.get("archive-v1/u/a.json"), null);
  await t.put("collection-v1/u/extra.json", {});
  await assert.rejects(copyArchiveObjects(s, t, true), /TARGET_EXTRA_KEYS/);
});

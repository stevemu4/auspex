import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import {
  BlobCaseRepository,
  archiveCacheStats,
  clearArchiveCaches,
} from "../lib/archive/repository.ts";
import { SharedArchiveRepository, visiblePlanLinks } from "../lib/archive/sharing.ts";
import { evidenceResponse } from "../lib/archive/evidence-response.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { maintenanceStore } from "../lib/archive/maintenance.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
class Memory {
  data = new Map();
  binaries = new Map();
  gets = 0;
  lists = 0;
  binaryReads = 0;
  async get(k) {
    this.gets++;
    return structuredClone(this.data.get(k) ?? null);
  }
  async list(p) {
    this.lists++;
    return [...this.data.keys()].filter((k) => k.startsWith(p)).reverse();
  }
  async put(k, v, only) {
    if (only && this.data.has(k)) throw Error("EXISTS");
    this.data.set(k, structuredClone(v));
  }
  async binaryGet(k) {
    this.binaryReads++;
    return this.binaries.get(k) ?? null;
  }
  async binaryPut(k, v) {
    this.binaries.set(k, v);
  }
}
const record = (id = "a") => ({
  id,
  ownerId: "owner",
  brandId: "brand",
  brandName: "测试",
  title: id,
  start: "2026-10-01",
  type: "新品",
  category: "其他",
  dateBasis: "官宣",
  version: 0,
  evidence: [],
  facts: [],
  runs: [],
  signal: { reportPublished: false },
  createdAt: "2026-10-01",
  updatedAt: "2026-10-01",
  stage: 0,
  evidenceCount: 0,
  requestId: "seed",
  merch: [],
  platforms: [],
});
const policy = { ownerId: "owner", selection: "all", caseIds: [], editorIds: [] };
const req = (caseId = "a", headers = {}) =>
  new Request(`http://localhost/api/archive/cases/${caseId}/evidence/img?thumbnail=1`, { headers });
async function fixture() {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "owner");
  const bytes = await sharp(randomBytes(1200 * 1600 * 3), {
    raw: { width: 1200, height: 1600, channels: 3 },
  })
    .png()
    .toBuffer();
  await store.binaryPut("original", Uint8Array.from(bytes).buffer);
  const saved = await repo.save(
    {
      ...record(),
      evidence: [{ id: "img", blobKey: "original", kind: "image", contentType: "image/png" }],
    },
    0,
    "seed",
  );
  return { store, repo, bytes, saved };
}
test("index reads only newest revisions once per request; filtering and private preferences stay separate", async () => {
  const store = new Memory(),
    writer = new BlobCaseRepository(store, "owner");
  for (const id of ["a", "b"]) {
    let r = record(id);
    for (let i = 0; i < 4; i++)
      r = await writer.save({ ...r, title: `${id}-${i}` }, i, `${id}-${i}`);
  }
  await store.put("archive-v1/owner/brands/brand.json", { id: "brand" });
  await store.put("archive-preferences-v2/reader/owner.json", { compare: ["a", "b"] });
  store.gets = store.lists = 0;
  const repo = new SharedArchiveRepository(store, "owner", "reader", false, {
    ...policy,
    selection: "selected",
    caseIds: ["a"],
  });
  const [rows, brands, prefs] = await Promise.all([repo.list(), repo.brands(), repo.preferences()]);
  assert.deepEqual(
    rows.map((r) => r.title),
    ["a-3"],
  );
  assert.equal(brands.length, 1);
  assert.deepEqual(prefs.compare, ["a"]);
  assert.equal(store.gets, 4);
  assert.equal(store.lists, 2);
  rows[0].title = "poison";
  assert.equal((await repo.list())[0].title, "a-3");
  const next = await writer.get("a");
  await writer.save({ ...next, title: "updated" }, next.version, "updated");
  assert.equal((await writer.list()).find((c) => c.id === "a").title, "updated");
  assert.equal(
    (
      await new SharedArchiveRepository(store, "owner", "reader", false, {
        ...policy,
        selection: "selected",
        caseIds: [],
      }).list()
    ).length,
    0,
  );
  const personal = { ...record(), briefs: [{ id: "private", ownerId: "owner" }] };
  assert.deepEqual(visiblePlanLinks(personal, "reader").briefs, []);
});
test("thumbnail reduces bytes, preserves full frame, revalidates and leaves original byte-exact", async () => {
  const { store, repo, bytes } = await fixture();
  const [response, concurrent] = await Promise.all([
    evidenceResponse(req(), repo, "a", "img"),
    evidenceResponse(req(), repo, "a", "img"),
  ]);
  assert.equal(store.binaryReads, 2); // One persistent-cache lookup and one original read.
  const thumb = Buffer.from(await response.arrayBuffer());
  assert.ok(thumb.length < bytes.length);
  assert.deepEqual(Buffer.from(await concurrent.arrayBuffer()), thumb);
  const info = await sharp(thumb).metadata();
  assert.equal(info.width, 750);
  assert.equal(info.height, 1000);
  assert.equal(response.headers.get("cache-control"), "private, no-cache, must-revalidate");
  assert.equal(response.headers.get("vary"), "Cookie");
  const cached = await evidenceResponse(
    req("a", { "if-none-match": response.headers.get("etag") }),
    repo,
    "a",
    "img",
  );
  assert.equal(cached.status, 304);
  assert.equal((await cached.arrayBuffer()).byteLength, 0);
  assert.equal(store.binaryReads, 2); // One persistent-cache lookup and one original read.
  const original = await evidenceResponse(new Request("http://localhost/image"), repo, "a", "img");
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), bytes);
  assert.equal(original.headers.get("cache-control"), "private, no-cache, must-revalidate");
});
test("cached thumbnail and matching ETag cannot bypass revoked case visibility", async () => {
  const { store, repo } = await fixture();
  const warm = await evidenceResponse(req(), repo, "a", "img");
  const denied = new SharedArchiveRepository(store, "owner", "reader", false, {
    ...policy,
    selection: "selected",
    caseIds: [],
  });
  await assert.rejects(
    evidenceResponse(req("a", { "if-none-match": warm.headers.get("etag") }), denied, "a", "img"),
    /NOT_FOUND/,
  );
  assert.equal(store.binaryReads, 2); // One persistent-cache lookup and one original read.
  const otherOwner = new BlobCaseRepository(store, "other");
  await assert.rejects(evidenceResponse(req(), otherOwner, "a", "img"), /NOT_FOUND/);
});
test("image cache is scoped to storage and revision; removed evidence is inaccessible immediately", async () => {
  const a = await fixture(),
    b = await fixture();
  const first = await evidenceResponse(req(), a.repo, "a", "img");
  const other = await evidenceResponse(req(), b.repo, "a", "img");
  assert.notEqual(first.headers.get("etag"), other.headers.get("etag"));
  await a.store.binaryPut("replacement", b.store.binaries.get("original"));
  const saved = await a.repo.save(
    { ...a.saved, evidence: [{ ...a.saved.evidence[0], blobKey: "replacement" }] },
    1,
    "replace",
  );
  const updated = await evidenceResponse(
    req("a", { "if-none-match": first.headers.get("etag") }),
    a.repo,
    "a",
    "img",
  );
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.get("etag"), first.headers.get("etag"));
  await a.repo.save({ ...saved, evidence: [] }, 2, "remove");
  await assert.rejects(
    evidenceResponse(
      req("a", { "if-none-match": updated.headers.get("etag") }),
      a.repo,
      "a",
      "img",
    ),
    /NOT_FOUND/,
  );
});
test("unsupported image derivatives fall back to unchanged original with authenticated revalidation", async () => {
  const { store, repo, saved } = await fixture();
  const bytes = Uint8Array.from([1, 2, 3]).buffer;
  await store.binaryPut("bad", bytes);
  await repo.save({ ...saved, evidence: [{ ...saved.evidence[0], blobKey: "bad" }] }, 1, "bad");
  const r = await evidenceResponse(req(), repo, "a", "img");
  assert.deepEqual(await r.arrayBuffer(), bytes);
  assert.equal(r.headers.get("cache-control"), "private, no-cache, must-revalidate");
});
test("local prefix listing preserves semantics and never includes neighboring directories or temp files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auspex-prefix-"));
  try {
    const store = new FileObjectStore(dir);
    await store.put("root/index/a/01.json", {});
    await store.put("root/index/b/01.json", {});
    await store.put("root/images/binary.json", {});
    await store.put("root/index/a/temp.tmp", {});
    assert.deepEqual(await store.list("root/index/a/"), ["root/index/a/01.json"]);
    assert.deepEqual(await store.list("root/index/a/0"), ["root/index/a/01.json"]);
    assert.deepEqual(await store.list("missing/"), []);
    await assert.rejects(store.list("../"), /INVALID_KEY/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a cold worker reuses the persistent thumbnail without downloading the original", async () => {
  const { store, repo } = await fixture();
  store.cacheNamespace = "persisted-fixture-" + crypto.randomUUID();
  const response = await evidenceResponse(req(), repo, "a", "img");
  const expected = await response.arrayBuffer();
  assert.equal(
    [...store.binaries.keys()].filter((key) => key.startsWith("archive-thumbnails-v2/")).length,
    1,
  );
  const fresh = await import(
    new URL("../lib/archive/evidence-response.ts?worker=" + crypto.randomUUID(), import.meta.url)
  );
  const originalRead = store.binaryGet.bind(store);
  let originalReads = 0;
  store.binaryGet = async (key) => {
    if (key === "original") {
      originalReads++;
      throw Error("ORIGINAL_MUST_NOT_BE_READ");
    }
    return originalRead(key);
  };
  const cold = await fresh.evidenceResponse(req(), repo, "a", "img");
  assert.deepEqual(await cold.arrayBuffer(), expected);
  assert.equal(originalReads, 0);
});

test("catalog shares raw rows across concurrent viewers but filters permissions, private links and preferences on every read", async () => {
  const store = new Memory();
  store.cacheNamespace = "catalog-test";
  const writer = new BlobCaseRepository(store, "owner");
  for (const id of ["a", "b"]) {
    await writer.save(
      { ...record(id), briefs: [{ ownerId: "first" }, { ownerId: "second" }] },
      0,
      id,
    );
  }
  await writer.putBrand({ id: "brand", name: "测试" });
  await store.put("archive-preferences-v2/first/owner.json", { compare: ["a", "b"] });
  const viewer = (id, allowed) =>
    new SharedArchiveRepository(store, "owner", id, false, {
      ...policy,
      selection: "selected",
      caseIds: allowed,
    });
  store.lists = 0;
  const [first, second] = await Promise.all([
    viewer("first", ["a"]).indexData(),
    viewer("second", ["b"]).indexData(),
  ]);
  assert.equal(store.lists, 2);
  assert.deepEqual(
    first.cases.map((c) => c.id),
    ["a"],
  );
  assert.deepEqual(
    second.cases.map((c) => c.id),
    ["b"],
  );
  assert.deepEqual(
    first.cases[0].briefs.map((b) => b.ownerId),
    ["first"],
  );
  assert.deepEqual(
    second.cases[0].briefs.map((b) => b.ownerId),
    ["second"],
  );
  assert.deepEqual(first.preferences.compare, ["a"]);
  assert.deepEqual(second.preferences.compare, []);
  first.cases[0].title = "local mutation";
  assert.equal((await viewer("first", ["a"]).indexData()).cases[0].title, "a");
  assert.deepEqual((await viewer("first", []).indexData()).brands, []);
  await writer.save({ ...record("a"), title: "new" }, 1, "update");
  assert.equal((await viewer("first", ["a"]).indexData()).cases[0].title, "new");
  const other = new SharedArchiveRepository(store, "other", "first", true, null);
  assert.deepEqual((await other.indexData()).cases, []);
});
test("failed catalog refresh recovers and another worker's edits appear after TTL", async (t) => {
  const store = new Memory();
  store.cacheNamespace = "ttl-test";
  const reader = new SharedArchiveRepository(store, "owner", "reader", false, policy);
  await store.put("archive-v1/owner/index/a/0000000001.json", record("a"));
  const original = store.list.bind(store);
  store.list = async () => {
    throw Error("offline");
  };
  await assert.rejects(reader.indexData(), /offline/);
  store.list = original;
  t.mock.timers.enable({ apis: ["Date"], now: 100000 });
  assert.equal((await reader.indexData()).cases.length, 1);
  await store.put("archive-v1/owner/index/b/0000000001.json", record("b"));
  t.mock.timers.tick(60001);
  assert.equal((await reader.indexData()).cases.length, 2);
});
test("cabinet counts and brand rows use the same permission filter and never send other brands or private plan links", async () => {
  const store = new Memory();
  const writer = new BlobCaseRepository(store, "owner");
  for (const [id, brandId] of [
    ["a", "tea"],
    ["b", "tea"],
    ["c", "coffee"],
  ]) {
    await writer.save(
      {
        ...record(id),
        brandId,
        brandName: brandId,
        briefs: [{ ownerId: "reader" }, { ownerId: "other" }],
      },
      0,
      id,
    );
    await writer.putBrand({ id: brandId, name: brandId });
  }
  const viewer = new SharedArchiveRepository(store, "owner", "reader", false, {
    ...policy,
    selection: "selected",
    caseIds: ["a", "c"],
  });
  await store.put("archive-preferences-v2/reader/owner.json", { compare: ["a", "b"] });
  const keys = await store.list("archive-v1/owner/index/");
  const rows = await Promise.all(keys.map(async (key) => ({ ...(await store.get(key)), key })));
  for (const projected of [false, true]) {
    if (projected) {
      store.directoryRows = async () => rows;
      store.getMany = async (keys) => Promise.all(keys.map((k) => store.get(k)));
    }
    const dir = await viewer.cabinetDirectory();
    assert.deepEqual({ ...dir.counts }, { tea: 1, coffee: 1 });
    assert.deepEqual(dir.preferences.compare, ["a"]);
    assert.equal("cases" in dir, false);
    const tea = await viewer.brandCases("tea");
    assert.deepEqual(
      tea.map((c) => c.id),
      ["a"],
    );
    assert.deepEqual(
      tea[0].briefs.map((b) => b.ownerId),
      ["reader"],
    );
    assert.deepEqual(await viewer.brandCases("missing"), []);
  }
});

test("directory and brandCaches reuse raw snapshots across viewers while preserving strict ACL and invalidation", async () => {
  clearArchiveCaches();
  const store = new Memory();
  store.cacheNamespace = "dir-brand-cache-test";
  const writer = new BlobCaseRepository(store, "owner");
  for (const [id, brandId] of [
    ["a", "heytea"],
    ["b", "heytea"],
    ["c", "chagee"],
  ]) {
    await writer.save(
      {
        ...record(id),
        brandId,
        brandName: brandId,
        briefs: [{ ownerId: "u1" }, { ownerId: "u2" }],
      },
      0,
      id,
    );
    await writer.putBrand({ id: brandId, name: brandId });
  }
  let dirCalls = 0;
  let getManyCalls = 0;
  const origList = store.list.bind(store);
  store.directoryRows = async (prefix) => {
    dirCalls++;
    const keys = await origList(prefix);
    const values = await Promise.all(keys.map(async (key) => ({ ...(await store.get(key)), key })));
    return [
      ...new Map(values.sort((a, b) => a.version - b.version).map((row) => [row.id, row])).values(),
    ];
  };
  store.getMany = async (keys) => {
    getManyCalls++;
    return Promise.all(keys.map((k) => store.get(k)));
  };

  const u1 = new SharedArchiveRepository(maintenanceStore(store), "owner", "u1", false, {
    ...policy,
    selection: "selected",
    caseIds: ["a", "c"],
  });
  const u2 = new SharedArchiveRepository(maintenanceStore(store), "owner", "u2", false, {
    ...policy,
    selection: "selected",
    caseIds: ["b"],
  });

  const [d1, d2] = await Promise.all([u1.cabinetDirectory(), u2.cabinetDirectory()]);
  assert.equal(dirCalls, 1);
  assert.deepEqual({ ...d1.counts }, { heytea: 1, chagee: 1 });
  assert.deepEqual({ ...d2.counts }, { heytea: 1 });

  const [b1, b2] = await Promise.all([u1.brandCases("heytea"), u2.brandCases("heytea")]);
  assert.equal(dirCalls, 1);
  assert.equal(getManyCalls, 2); // 1 for brands, 1 for heytea brandCases (shared by u1 & u2)
  assert.deepEqual(
    b1.map((c) => c.id),
    ["a"],
  );
  assert.deepEqual(
    b2.map((c) => c.id),
    ["b"],
  );
  assert.deepEqual(
    b1[0].briefs.map((x) => x.ownerId),
    ["u1"],
  );
  assert.deepEqual(
    b2[0].briefs.map((x) => x.ownerId),
    ["u2"],
  );
  assert.ok(archiveCacheStats().directoryHits >= 1);
  assert.ok(archiveCacheStats().brandHits >= 1);

  assert.equal((await u1.brandCases("chagee")).length, 1);
  assert.equal(dirCalls, 1);
  // Saving a case invalidates directory and brand caches immediately.
  const cur = await writer.get("a");
  await writer.save({ ...cur, title: "heytea-updated" }, cur.version, "u-save");
  const refreshed = await u1.brandCases("heytea");
  assert.equal(refreshed[0].title, "heytea-updated");
  assert.equal(dirCalls, 2);
  const updated = await writer.get("a");
  await writer.save(
    { ...updated, brandId: "chagee", brandName: "chagee" },
    updated.version,
    "move-brand",
  );
  assert.deepEqual(await u1.brandCases("heytea"), []);
  assert.deepEqual((await u1.brandCases("chagee")).map((c) => c.id).sort(), ["a", "c"]);
});
test("comparison sends four search fields; saved selection returns the viewer's own plan links", async () => {
  const store = new Memory(),
    writer = new BlobCaseRepository(store, "owner");
  await writer.save(
    { ...record("a"), briefs: [{ ownerId: "u" }, { ownerId: "private" }] },
    0,
    "create-a",
  );
  await writer.save(record("b"), 0, "create-b");
  const repo = new SharedArchiveRepository(store, "owner", "u", false, {
    ...policy,
    selection: "selected",
    caseIds: ["a"],
  });
  const saved = await repo.saveComparison(["a"]);
  assert.deepEqual(
    saved[0].briefs.map((x) => x.ownerId),
    ["u"],
  );
  const index = await repo.comparisonData();
  assert.deepEqual(
    index.options.map((x) => x.id),
    ["a"],
  );
  assert.deepEqual(Object.keys(index.options[0]).sort(), ["brandName", "id", "start", "title"]);
  assert.deepEqual(await repo.casePreferences(), { compare: ["a"] });
  assert.deepEqual(
    index.cases[0].briefs.map((x) => x.ownerId),
    ["u"],
  );
  await assert.rejects(repo.saveComparison(["b"]), /NOT_FOUND/);
});

async function editingFixture(inactive = false) {
  const store = new Memory();
  const editor = new SharedArchiveRepository(store, "owner", "editor", true, policy);
  const reader = new SharedArchiveRepository(store, "owner", "reader", false, policy);
  await editor.putBrand({ id: "brand", name: "测试" });
  await editor.putBrand({ id: "coco", name: "都可" });
  const hidden = { brandId: "coco", brandName: "都可" };
  const first = await editor.save(
    {
      ...record(),
      ...(inactive ? hidden : {}),
      evidence: [{ id: "img", blobKey: "original", kind: "image" }],
    },
    0,
    "create",
  );
  return { store, editor, reader, first, hidden };
}
test("editor saves an inactive case and refreshes the versioned index", async () => {
  const { editor, first, store } = await editingFixture(true);
  const next = await editor.save({ ...first, title: "edited" }, 1, "edit");
  assert.equal(next.version, 2);
  assert.equal((await store.get("archive-v1/owner/index/a/0000000002.json")).title, "edited");
});
test("moving into an inactive brand updates the index, directory, original list and detail", async () => {
  const { editor, reader, store, first, hidden } = await editingFixture();
  assert.equal((await reader.cabinetDirectory()).counts.brand, 1);
  await editor.save({ ...first, ...hidden }, 1, "move");
  assert.equal((await store.get("archive-v1/owner/index/a/0000000002.json")).brandId, "coco");
  assert.equal((await reader.cabinetDirectory()).counts.brand || 0, 0);
  assert.deepEqual(await reader.brandCases("brand"), []);
  assert.equal(await reader.readableCase("a"), null);
});
test("moving back to an active brand makes the case visible in its new list", async () => {
  const { editor, reader, first } = await editingFixture(true);
  await editor.save({ ...first, brandId: "brand", brandName: "测试" }, 1, "restore");
  assert.equal((await reader.brandCases("brand"))[0].id, "a");
  assert.equal((await reader.readableCase("a")).version, 2);
});
test("inactive detail, evidence and comparison stay hidden from readers", async () => {
  const { reader, store } = await editingFixture(true);
  await store.put("archive-preferences-v2/reader/owner.json", { compare: ["a"] });
  assert.equal(await reader.readableCase("a"), null);
  await assert.rejects(evidenceResponse(req(), reader, "a", "img"), /NOT_FOUND/);
  assert.deepEqual(await reader.casePreferences(), { compare: [] });
  assert.deepEqual((await reader.comparisonData()).options, []);
  await assert.rejects(reader.saveComparison(["a"]), /NOT_FOUND/);
});
test("replaying an inactive case save returns the original version", async () => {
  const { editor, first } = await editingFixture(true);
  const next = await editor.save({ ...first, title: "edited" }, 1, "edit");
  await editor.save({ ...next, title: "later" }, 2, "later");
  assert.deepEqual(await editor.save({ ...first, title: "edited" }, 1, "edit"), next);
  assert.equal((await editor.get("a")).version, 3);
});

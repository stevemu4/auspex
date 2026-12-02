import test from "node:test";
import assert from "node:assert/strict";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { newCaseFromPlan, linkPlan, readCasePlan } from "../lib/archive/briefs.ts";
import {
  readSharingPolicy,
  saveSharingPolicy,
  sharingRights,
  SharedArchiveRepository,
  visiblePlanLinks,
  requireArchiveEditor,
} from "../lib/archive/sharing.ts";
class Memory {
  data = new Map();
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async put(k, v, only) {
    if (only && this.data.has(k)) throw Error("EXISTS");
    this.data.set(k, structuredClone(v));
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
}
const entry = (id) => ({
  id,
  createdAt: "2026-09-22",
  brand: "测试茶饮",
  campaignName: id,
  overallConfidence: "low",
  form: { brand: "测试茶饮", project: id },
  result: { summary: "私有方案" },
});
const input = { category: "其他", type: "新品", start: "2026-09-22", dateBasis: "官宣" };
async function setup() {
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "owner");
  const a = await repo.save(newCaseFromPlan(entry("a"), input, "owner"), 0, "seed-a");
  const b = await repo.save(newCaseFromPlan(entry("b"), input, "owner"), 0, "seed-b");
  const policy = await saveSharingPolicy(
    store,
    { id: "owner", admin: true },
    { ownerId: "owner", selection: "selected", caseIds: [a.id], editorIds: ["editor"] },
    0,
  );
  return { store, repo, a, b, policy };
}
test("readers see the selected shared archive, cannot guess private cases, and cannot mutate it", async () => {
  const { store, a, b, policy } = await setup();
  const rights = sharingRights("reader", false, policy);
  const repo = new SharedArchiveRepository(store, rights.ownerId, "reader", rights.canEdit, policy);
  assert.deepEqual(
    (await repo.list()).map((c) => c.id),
    [a.id],
  );
  assert.equal(await repo.get(b.id), null);
  assert.throws(() => requireArchiveEditor(rights), /ARCHIVE_READ_ONLY/);
  await assert.rejects(
    repo.save({ ...a, title: "changed" }, a.version, "edit"),
    /ARCHIVE_READ_ONLY/,
  );
  await assert.rejects(repo.putBrand({ id: "x" }), /ARCHIVE_READ_ONLY/);
  await assert.rejects(repo.job("guessed-job"), /ARCHIVE_READ_ONLY/);
  await assert.rejects(repo.putJob({ id: "guessed-job" }), /ARCHIVE_READ_ONLY/);
  assert.deepEqual(await repo.pendingJobs(), []);
  assert.equal((await new BlobCaseRepository(store, "owner").get(a.id)).title, a.title);
});
test("editors write shared content with their actor id and revocation affects the next request", async () => {
  const { store, a, policy } = await setup();
  let rights = sharingRights("editor", false, policy);
  let repo = new SharedArchiveRepository(store, rights.ownerId, "editor", rights.canEdit, policy);
  const saved = await repo.save({ ...a, title: "由编辑者补充" }, a.version, "edit");
  assert.equal(saved.ownerId, "owner");
  assert.equal(saved.updatedBy, "editor");
  const revoked = await saveSharingPolicy(
    store,
    { id: "owner", admin: true },
    { ...policy, editorIds: [] },
    policy.version,
  );
  rights = sharingRights("editor", false, revoked);
  repo = new SharedArchiveRepository(store, rights.ownerId, "editor", rights.canEdit, revoked);
  await assert.rejects(repo.save(saved, saved.version, "blocked"), /ARCHIVE_READ_ONLY/);
  await assert.rejects(
    saveSharingPolicy(
      store,
      { id: "editor", admin: false },
      { ...revoked, editorIds: ["editor"] },
      revoked.version,
    ),
    /FORBIDDEN/,
  );
});
test("shared comparison selections remain private and do not edit the owner preferences", async () => {
  const { store, a, b, policy } = await setup();
  const r = (id) => new SharedArchiveRepository(store, "owner", id, false, policy);
  await r("reader-a").setPreferences([a.id]);
  assert.deepEqual(await r("reader-a").preferences(), { compare: [a.id] });
  assert.deepEqual(await r("reader-b").preferences(), { compare: [] });
  await assert.rejects(r("reader-a").setPreferences([b.id]), /NOT_FOUND/);
  assert.equal(await store.get("archive-v1/owner/preferences.json"), null);
});
test("sharing never exposes another author plan links or immutable plan snapshots", async () => {
  const { store, repo, a, policy } = await setup();
  await linkPlan(repo, "owner", entry("private-owner"), { caseId: a.id });
  const editRepo = new SharedArchiveRepository(store, "owner", "editor", true, policy);
  let saved = await linkPlan(editRepo, "owner", entry("private-editor"), {
    caseId: a.id,
    planOwnerId: "editor",
  });
  // Legacy links without author metadata remain owned by the original case owner.
  saved.briefs[0].ownerId = undefined;
  saved = await repo.save(saved, saved.version, "legacy-ref");
  assert.deepEqual(visiblePlanLinks(saved, "reader").briefs, []);
  assert.deepEqual(
    visiblePlanLinks(saved, "editor").briefs.map((p) => p.id),
    ["private-editor"],
  );
  assert.deepEqual(
    visiblePlanLinks(saved, "owner").briefs.map((p) => p.id),
    ["private-owner"],
  );
  await assert.rejects(readCasePlan(editRepo, a.id, "private-owner", "editor"), /NOT_FOUND/);
  await assert.rejects(readCasePlan(repo, a.id, "private-editor", "owner"), /NOT_FOUND/);
  assert.equal(
    (await readCasePlan(editRepo, a.id, "private-editor", "editor")).id,
    "private-editor",
  );
});
test("sharing activation fails closed and preserves immutable policy revisions under concurrency", async () => {
  const store = new Memory();
  assert.equal(await readSharingPolicy(store), null);
  assert.equal(sharingRights("reader", false, null).canEdit, false);
  await assert.rejects(
    saveSharingPolicy(
      store,
      { id: "owner", admin: true },
      { ownerId: "another", selection: "all", caseIds: [], editorIds: [] },
      0,
    ),
    /FORBIDDEN/,
  );
  const base = { ownerId: "owner", selection: "all", caseIds: [], editorIds: [] };
  const results = await Promise.allSettled([
    saveSharingPolicy(store, { id: "owner", admin: true }, base, 0),
    saveSharingPolicy(store, { id: "owner", admin: true }, { ...base, editorIds: ["editor"] }, 0),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(
    saveSharingPolicy(store, { id: "owner", admin: true }, { ...base, ownerId: "another" }, 1),
    /FORBIDDEN/,
  );
  assert.equal((await readSharingPolicy(store)).version, 1);
});

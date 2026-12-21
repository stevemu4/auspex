import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { BlobCaseRepository } from "../lib/archive/repository.ts";

// Bundle the real handler; replace only external model/preview boundaries.
const compiled = await build({
  entryPoints: ["lib/archive/ingest.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  packages: "external",
  plugins: [
    {
      name: "isolated-ingest-boundaries",
      setup(b) {
        b.onResolve({ filter: /^\.\/model$/ }, () => ({ path: "model", namespace: "fixture" }));
        b.onResolve({ filter: /^\.\/store$/ }, () => ({ path: "store", namespace: "fixture" }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({
          contents:
            a.path === "store"
              ? "export const previewEnabled=()=>false;"
              : "export const visionConfigured=()=>true; export const extract=(...args)=>globalThis.__ingestExtract(...args);",
        }));
      },
    },
  ],
});
const { ingest, commit } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);
class Memory {
  data = new Map();
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
  async put(k, v, only) {
    if (only && this.data.has(k)) throw Error("PRECONDITION_FAILED");
    this.data.set(k, structuredClone(v));
  }
}
const form = (text = "喜茶新品原文") => {
  const f = new FormData();
  f.set("requestId", "retry-id");
  f.set("text", text);
  return f;
};
async function setup(fn) {
  const old = process.env.RBB_KEY;
  process.env.RBB_KEY = "fixture-not-a-secret";
  const store = new Memory(),
    repo = new BlobCaseRepository(store, "owner");
  try {
    await fn(repo, store);
  } finally {
    if (old === undefined) delete process.env.RBB_KEY;
    else process.env.RBB_KEY = old;
    delete globalThis.__ingestExtract;
  }
}
test("database interruption after extraction resumes checkpoint without another model call", () =>
  setup(async (repo) => {
    let calls = 0;
    globalThis.__ingestExtract = async () => {
      calls++;
      return { title: "已提取的标题", verbatim: ["喜茶新品原文"] };
    };
    const list = repo.list.bind(repo);
    let failed = false;
    repo.list = async () => {
      if (!failed) {
        failed = true;
        throw Error("DATABASE_UNAVAILABLE");
      }
      return list();
    };
    await assert.rejects(ingest(repo, "owner", form()), /DATABASE_UNAVAILABLE/);
    const job = await ingest(repo, "owner", form());
    assert.equal(job.status, "ready");
    assert.equal(job.draft.title, "已提取的标题");
    assert.equal(calls, 1);
    assert.deepEqual(await ingest(repo, "owner", form()), job);
    assert.equal(calls, 1);
  }));
test("uncertain paid call becomes an editable preserved draft on retry and never repeats the charge", () =>
  setup(async (repo) => {
    let calls = 0;
    globalThis.__ingestExtract = async () => {
      calls++;
      throw Error("UPSTREAM_TIMEOUT");
    };
    await assert.rejects(ingest(repo, "owner", form()), /UPSTREAM_TIMEOUT/);
    const job = await ingest(repo, "owner", form());
    assert.equal(calls, 1);
    assert.equal(job.mode, "manual");
    assert.equal(job.evidence.text, "喜茶新品原文");
    assert.match(job.recoveryMessage, /不会重复调用/);
    assert.equal(job.draft.start, "");
  }));
test("legacy failed marker is recoverable and changed input cannot reuse an incomplete request", () =>
  setup(async (repo, store) => {
    globalThis.__ingestExtract = async () =>
      assert.fail("no paid retry of uncertain legacy marker");
    await store.put(repo.root + "attempts/retry-id.json", { requestId: "retry-id" }, true);
    repo.list = async () => {
      throw Error("DATABASE_UNAVAILABLE");
    };
    await assert.rejects(ingest(repo, "owner", form()), /DATABASE_UNAVAILABLE/);
    await assert.rejects(ingest(repo, "owner", form("另一份材料")), /INGEST_INPUT_CHANGED/);
    repo.list = async () => [];
    const job = await ingest(repo, "owner", form());
    assert.equal(job.mode, "manual");
    assert.ok(job.recoveryMessage);
  }));
test("concurrent submits cannot both start extraction and an expired claim can recover", () =>
  setup(async (repo, store) => {
    let started, finish;
    const begun = new Promise((r) => (started = r)),
      held = new Promise((r) => (finish = r));
    let calls = 0;
    globalThis.__ingestExtract = async () => {
      calls++;
      started();
      await held;
      return { title: "新品", verbatim: [] };
    };
    await store.put(repo.root + "ingest-locks/retry-id/0000000001.json", { until: 0 }, true);
    const first = ingest(repo, "owner", form());
    await begun;
    await assert.rejects(ingest(repo, "owner", form()), /INGEST_BUSY/);
    finish();
    await first;
    assert.equal(calls, 1);
  }));
test("QA-01 completed jobs check content and actor before replay or billing", () =>
  setup(async (repo) => {
    let calls = 0;
    globalThis.__ingestExtract = async () => {
      calls++;
      return { verbatim: [] };
    };
    const job = await ingest(repo, "owner", form());
    assert.deepEqual(await ingest(repo, "owner", form()), job);
    const image = form();
    image.set("file", new File(["different"], "a.png", { type: "image/png" }));
    for (const f of [image, form("改稿")])
      await assert.rejects(ingest(repo, "owner", f), /INGEST_INPUT_CHANGED/);
    await assert.rejects(ingest(repo, "owner", form(), "editor2"), /INGEST_INPUT_CHANGED/);
    assert.equal(calls, 1);
  }));
test("QA-02 / BE-01,02 merge replay repairs directory and keeps both authors and proposals", () =>
  setup(async (repo, store) => {
    globalThis.__ingestExtract = async () => ({ verbatim: [] });
    const fields = {
      brand: "某茶",
      title: "秋日",
      type: "新品",
      start: "2026-09-01",
      observedAt: "2026-09-01",
      dateBasis: "首见",
      category: "其他",
      source: "原文",
    };
    const submit = (id, text, actor = "owner") => {
      const f = form(text);
      f.set("requestId", id);
      return ingest(repo, "owner", f, actor);
    };
    await submit("a", "新品");
    const { caseId } = await commit(repo, "owner", "a", { decision: "new", fields });
    const merge = (id, ip, version) =>
      commit(repo, "owner", id, {
        decision: "merge",
        targetCaseId: caseId,
        version,
        fields: { ...fields, ip, ipKind: "动漫" },
      });
    await submit("b", "纸袋", "editor");
    await submit("c", "杯套");
    await merge("b", "甲", 1);
    await assert.rejects(merge("c", "乙", 1), /VERSION_CONFLICT/);
    assert.equal((await submit("d", "杯套")).duplicateCaseId, undefined);
    const put = store.put.bind(store);
    store.put = async (k, ...args) => {
      if (k.includes("/index/")) throw Error("index unavailable");
      return put(k, ...args);
    };
    await assert.rejects(merge("c", "乙", 2), /index unavailable/);
    store.put = put;
    await merge("c", "乙", 2);
    await merge("c", "乙", 2);
    const fresh = new BlobCaseRepository(store, "owner"),
      saved = await fresh.get(caseId);
    assert.equal((await fresh.list())[0].version, 3);
    assert.equal(saved.ip.name, "甲");
    assert.deepEqual(
      saved.evidence.map((e) => e.text),
      ["新品", "纸袋", "杯套"],
    );
    assert.equal(saved.evidence[1].uploadedBy, "editor");
    assert.deepEqual(saved.facts.find((f) => f.value === "乙").evidenceIds, ["ev-c"]);
  }));

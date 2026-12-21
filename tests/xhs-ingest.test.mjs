import test from "node:test";
import assert from "node:assert/strict";
import { handleXhsRequest, receiveCapture, validateCapture } from "../lib/archive/xhs-ingest.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { fetchPublicText } from "../lib/archive/safe-fetch.ts";

class Memory {
  data = new Map();
  async get(k) {
    return structuredClone(this.data.get(k) ?? null);
  }
  async put(k, v, fresh = false) {
    if (fresh && this.data.has(k)) throw Error("PRECONDITION_FAILED");
    this.data.set(k, structuredClone(v));
  }
  async list(p) {
    return [...this.data.keys()].filter((k) => k.startsWith(p));
  }
  async binaryGet() {
    throw Error("MUST_NOT_FETCH_IMAGE");
  }
  async binaryPut() {
    throw Error("MUST_NOT_WRITE_IMAGE");
  }
}
const accounts = { heytea: { brand: "喜茶", profileId: "5b2b42474eacab7d870eff8f" } };
const env = {
  AUSPEX_XHS_INGEST_TOKEN: "test-only-token-".repeat(4),
  AUSPEX_XHS_OWNER_ID: "local-preview",
  AUSPEX_XHS_ACCOUNTS: JSON.stringify(accounts),
  NODE_ENV: "development",
  AUSPEX_LOCAL_PREVIEW: "1",
};
const sample = () => ({
  noteId: "6ad9bdd40000000032021970",
  account: "heytea",
  brand: "喜茶",
  url: "https://www.xiaohongshu.com/user/profile/5b2b42474eacab7d870eff8f/6ad9bdd40000000032021970?xsec_token=private",
  title: "灵感采风 from「景泰蓝」",
  body: "10/23 起，京津冀地区到店下单指定茶饮，赠周边刮刮卡。",
  tags: ["喜茶"],
  images: ["http://sns-webpic-qc.xhscdn.com/example.webp"],
  publishedAt: "2026-10-23T14:00:00+08:00",
  publishedRaw: "2小时前 广东",
  precision: "exact",
  capturedAt: new Date().toISOString(),
  likes: 251,
  collects: 41,
  comments: 89,
});
const request = (body = sample(), token = env.AUSPEX_XHS_INGEST_TOKEN) =>
  new Request("http://127.0.0.1/api/ingest/xhs", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

test("xhs authentication fails closed before opening storage", async () => {
  const store = () => {
    throw Error("STORAGE_MUST_NOT_OPEN");
  };
  assert.equal((await handleXhsRequest(request(), store, {})).status, 503);
  assert.equal((await handleXhsRequest(request(sample(), "wrong"), store, env)).status, 401);
});
test("xhs production delivery is bound to the existing shared owner", async () => {
  const s = new Memory();
  const prod = { ...env, NODE_ENV: "production" };
  assert.equal((await handleXhsRequest(request(), () => s, prod)).status, 403);
  await s.put("archive-access-v1/versions/0000000001.json", { ownerId: "other" });
  assert.equal((await handleXhsRequest(request(), () => s, prod)).status, 403);
  await s.put("archive-access-v1/versions/0000000001.json", { ownerId: "local-preview" });
  assert.equal((await handleXhsRequest(request(), () => s, prod)).status, 202);
});
test("xhs creates a review draft with original body, not an activity date or published case", async () => {
  const s = new Memory();
  const response = await handleXhsRequest(request(), () => s, env);
  assert.equal(response.status, 202);
  const result = await response.json();
  const repo = new BlobCaseRepository(s, "local-preview");
  const job = await repo.job(result.jobId);
  assert.equal(job.draft.start, "");
  assert.equal(job.draft.end, "");
  assert.equal(job.mode, "manual");
  assert.equal(job.status, "ready");
  assert.equal(job.evidence.xhs.publishedAt, "2026-10-23T06:00:00.000Z");
  assert.equal(job.evidence.xhs.body, sample().body);
  assert.equal(job.evidence.xhs.comments, 89);
  assert.ok(job.evidence.url.endsWith("/explore/" + sample().noteId));
  assert.ok(!JSON.stringify(job).includes("xsec_token"));
  assert.deepEqual(await repo.list(), []);
  assert.equal((await repo.pendingJobs()).length, 1);
});
test("xhs concurrent duplicates create one job and never reset a committed job", async () => {
  const s = new Memory();
  const capture = validateCapture(sample(), accounts);
  const results = await Promise.all(
    Array.from({ length: 4 }, () => receiveCapture(s, "local-preview", capture)),
  );
  assert.equal(results.filter((r) => r.status === "accepted").length, 1);
  const repo = new BlobCaseRepository(s, "local-preview");
  const job = await repo.job(results[0].jobId);
  job.status = "committed";
  job.caseId = "existing-case";
  await repo.putJob(job);
  const retry = await receiveCapture(s, "local-preview", {
    ...capture,
    likes: 300,
    capturedAt: new Date().toISOString(),
  });
  assert.equal(retry.state, "committed");
  assert.equal(retry.status, "duplicate");
  assert.equal((await repo.job(job.id)).caseId, "existing-case");
  await assert.rejects(
    receiveCapture(s, "local-preview", { ...capture, body: "正文已变" }),
    /REQUEST_CONFLICT/,
  );
});
test("xhs validates brand allowlist, source paths and image domains", async () => {
  for (const update of [
    { brand: "其他" },
    { account: "other" },
    { url: "https://evil.example/explore/" + sample().noteId },
    { url: "https://www.xiaohongshu.com/user/profile/aaaaaaaaaaaaaaaaaaaaaaaa/" + sample().noteId },
    { images: ["http://127.0.0.1/a.jpg"] },
    { images: ["https://evilxhscdn.com/a.jpg"] },
    { body: "", title: "" },
    { likes: -1 },
    { precision: "invented" },
  ]) {
    assert.throws(() => validateCapture({ ...sample(), ...update }, accounts));
  }
});
test("xhs bounds streaming input and rejects malformed JSON", async () => {
  const s = new Memory();
  assert.equal(
    (await handleXhsRequest(request({ ...sample(), body: "文".repeat(50000) }), () => s, env))
      .status,
    413,
  );
  const malformed = new Request("http://localhost/api/ingest/xhs", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.AUSPEX_XHS_INGEST_TOKEN}`,
      "content-type": "application/json",
    },
    body: "{",
  });
  assert.equal((await handleXhsRequest(malformed, () => s, env)).status, 400);
  assert.equal(s.data.size, 0);
});
test("xhs quota preserves duplicate retries while limiting new jobs", async () => {
  const s = new Memory(),
    options = { ...env, AUSPEX_XHS_DAILY_LIMIT: "1" };
  assert.equal((await handleXhsRequest(request(), () => s, options)).status, 202);
  assert.equal((await handleXhsRequest(request(), () => s, options)).status, 200);
  const n = sample();
  n.noteId = "aaaaaaaaaaaaaaaaaaaaaaaa";
  n.url = `https://www.xiaohongshu.com/explore/${n.noteId}`;
  assert.equal((await handleXhsRequest(request(n), () => s, options)).status, 429);
});
test("server text fetch blocks xiaohongshu and xhslink before DNS/network", async () => {
  for (const url of [
    "https://www.xiaohongshu.com/explore/a",
    "https://xiaohongshu.com/a",
    "http://xhslink.com/a",
    "https://www.xhslink.com/a",
  ]) {
    await assert.rejects(fetchPublicText(url), /SOURCE_REQUIRES_LOCAL_CAPTURE/);
  }
});
test("BE-06 title-only notes keep an empty body as an unconfirmed draft", async () => {
  const store = new Memory();
  const capture = validateCapture({ ...sample(), body: "" }, accounts);
  await receiveCapture(store, "local-preview", capture);
  const repo = new BlobCaseRepository(store, "local-preview");
  const job = await repo.job("xhs-" + capture.noteId);
  assert.equal(job.evidence.xhs.body, "");
  assert.equal(job.status, "ready");
  assert.deepEqual(await repo.list(), []);
});

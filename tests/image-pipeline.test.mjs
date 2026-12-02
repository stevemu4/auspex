import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  enqueue,
  jobs,
  saveJob,
  lock,
  atomic,
  root,
  extractImages,
  parseFindings,
} from "../lib/image-pipeline/state.ts";
import { checkUrl, isPublicAddress } from "../lib/archive/safe-fetch.ts";
import { candidate, candidateAsset, reviewCandidate } from "../lib/image-pipeline/review.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository, digest } from "../lib/archive/repository.ts";

test("article image extraction excludes SocialBeta footer and duplicate/lazy sources", () => {
  const html =
    '<html><img src="/avatar.jpg"><div class="content"><img src="/a.jpg" data-src="/a.jpg"><img data-original="//cdn.example.com/b.png">[SocialBeta]<img src="/after-credit.jpg"></div><img src="/unrelated.jpg"></html>';
  assert.deepEqual(extractImages(html, "https://socialbeta.com/campaign/1"), [
    "https://socialbeta.com/a.jpg",
    "https://cdn.example.com/b.png",
    "https://socialbeta.com/after-credit.jpg",
  ]);
  assert.deepEqual(
    extractImages('<html><img src="/unrelated.jpg"></html>', "https://socialbeta.com/campaign/1"),
    [],
  );
  assert.deepEqual(extractImages("![poster](https://example.com/p.jpg)", "https://example.com"), [
    "https://example.com/p.jpg",
  ]);
});
test("untrusted model output must cover each actual image index exactly once", () => {
  const f = {
    index: 0,
    match: "yes",
    confidence: "high",
    group: "包材",
    caption: "联名纸杯",
    visibleText: "",
    reason: "联名角色一致",
  };
  assert.equal(
    parseFindings("```json\n" + JSON.stringify({ images: [f] }) + "\n```", 1)[0].caption,
    "联名纸杯",
  );
  for (const images of [
    [f, f],
    [{ ...f, index: 1 }],
    [{ ...f, group: "URL" }],
    [{ ...f, caption: "" }],
    [],
  ])
    assert.throws(() => parseFindings(JSON.stringify({ images }), 1));
});
test("network policy rejects local/private targets including synthetic IP literals", () => {
  for (const url of [
    "http://127.0.0.1/x",
    "http://10.0.0.2",
    "http://localhost",
    "http://198.18.1.12",
    "http://[::1]",
    "file:///tmp/x",
    "https://u:p@example.com",
  ])
    assert.throws(() => checkUrl(url));
  assert.equal(isPublicAddress("121.41.45.22"), true);
  assert.equal(isPublicAddress("192.168.1.5"), false);
});
test("durable queue coalesces starts, recovers stale worker lock, and preserves partial progress", async () => {
  const cwd = process.cwd(),
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-images-"));
  process.chdir(tmp);
  try {
    const first = await enqueue([{ caseId: "c1", title: "One" }]);
    const same = await enqueue([{ caseId: "c2", title: "Two" }]);
    assert.equal(same.id, first.id);
    first.status = "running";
    first.items[0].status = "running";
    first.items[0].added = 2;
    await saveJob(first);
    assert.equal((await jobs())[0].items[0].added, 2);
    await fs.writeFile(path.join(root(), "worker.lock"), "2147483647");
    const unlock = await lock("worker");
    await assert.rejects(() => lock("worker"), /BUSY/);
    await unlock();
    first.status = "done";
    await saveJob(first);
    assert.notEqual((await enqueue([{ caseId: "c2", title: "Two" }])).id, first.id);
  } finally {
    process.chdir(cwd);
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
test("candidate review only writes a new immutable case version once, preserving campaign facts", async () => {
  const cwd = process.cwd(),
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-review-"));
  process.chdir(tmp);
  try {
    const store = new FileObjectStore(path.join(tmp, ".archive-preview")),
      repo = new BlobCaseRepository(store, "local-preview");
    const original = {
      id: "case1",
      brandId: "brand1",
      brandName: "品牌",
      title: "联名",
      category: "其他",
      type: "联名",
      start: "2026-04-01",
      end: "",
      version: 0,
      material: [{ label: "杯材", value: "未确认" }],
      campaign: { events: [] },
      facts: [],
      evidence: [],
      runs: [],
      briefs: [],
      stage: "待投料",
      ownerId: "local-preview",
    };
    const saved = await repo.save(original, 0, "seed");
    const bytes = Buffer.from("fixture"),
      sha256 = digest(bytes),
      url = "https://example.com/photo.jpg",
      id = digest("case1" + sha256);
    await atomic(path.join(root(), "assets", digest(url) + ".json"), {
      width: 1000,
      height: 1000,
      contentType: "image/jpeg",
      sha256,
    });
    await fs.writeFile(path.join(root(), "assets", digest(url)), bytes);
    await atomic(path.join(root(), "findings", id + ".json"), {
      caseId: "case1",
      title: "联名",
      sourceUrl: "https://example.com/article",
      imageUrl: url,
      sha256,
      status: "review",
      index: 0,
      match: "uncertain",
      confidence: "medium",
      group: "包材",
      caption: "联名杯",
      visibleText: "",
      reason: "待核",
    });
    await assert.rejects(() => candidate("../secret"), /INVALID_ID/);
    assert.equal((await candidateAsset(await candidate(id))).bytes.length, bytes.length);
    await assert.rejects(
      () => reviewCandidate(id, "approve", repo, store, { caption: "" }),
      /INVALID_FIELDS/,
    );
    await reviewCandidate(id, "approve", repo, store, {
      caption: "已复核的联名杯",
      group: "包材",
      rationale: "原报道与画面相符",
    });
    await reviewCandidate(id, "approve", repo, store);
    const current = await repo.get("case1");
    assert.equal(current.version, saved.version + 1);
    assert.equal(current.evidence.length, 1);
    assert.equal((await candidate(id)).reviewDecision.rationale, "原报道与画面相符");
    assert.match(current.evidence[0].text, /原报道与画面相符/);
    assert.equal(current.evidence[0].caption, "已复核的联名杯");
    assert.deepEqual(current.material, original.material);
    assert.deepEqual(current.campaign, original.campaign);
    assert.equal(
      (await store.get("archive-v1/local-preview/cases/case1/versions/0000000001.json")).evidence
        .length,
      0,
    );
  } finally {
    process.chdir(cwd);
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("atomic file store never lists temporary records and respects immutable creation", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-atomic-"));
  try {
    const store = new FileObjectStore(tmp);
    await store.put("cases/one.json", { version: 1 }, true);
    await assert.rejects(() => store.put("cases/one.json", { version: 2 }, true));
    assert.deepEqual(await store.get("cases/one.json"), { version: 1 });
    await fs.writeFile(path.join(tmp, "cases/unfinished.tmp"), "partial");
    assert.deepEqual(await store.list("cases/"), ["cases/one.json"]);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test("4A body is isolated from recommended images and opaque lazy values are not URLs", () => {
  assert.deepEqual(
    extractImages(
      '<html><div id="post-body"><img src="https://cdn.example.com/a.jpg"></div><img src="https://cdn.example.com/recommend.jpg"></html>',
      "https://www.4anet.com/p/example",
    ),
    ["https://cdn.example.com/a.jpg"],
  );
  assert.deepEqual(
    extractImages(
      '<html><article><img data-src="EmSa7bvKq1EE4aebFHMv93uDcYDWB9IW8aH+nBKtQqabPfPTBMVhBXp4vcnXvkg4o6MDo8dC/w8+rA++b6zJP7WTzmKYPwYvFkmu9a+AK6w="></article></html>',
      "https://m.sohu.com/a/1",
    ),
    [],
  );
});

test("review decisions survive reruns, even when the same image is rediscovered on another page", async () => {
  const { reuseFinding } = await import("../lib/image-pipeline/state.ts");
  for (const status of ["rejected", "approved"])
    assert.equal(
      reuseFinding({ status, sourceUrl: "https://one.example/a" }, "https://two.example/b"),
      true,
    );
  assert.equal(
    reuseFinding({ status: "review", sourceUrl: "https://one.example/a" }, "https://one.example/a"),
    true,
  );
  assert.equal(
    reuseFinding({ status: "review", sourceUrl: "https://one.example/a" }, "https://two.example/b"),
    false,
  );
});
test("public asset downloader handles compressed HTML and common JPEG MIME spelling with output limits", async () => {
  const { decodeAssetBody, normalizeAssetType } = await import(
    "../lib/image-pipeline/public-asset.ts"
  );
  const { gzipSync, brotliCompressSync, deflateSync } = await import("node:zlib");
  const input = Buffer.from("<article>公开报道</article>");
  for (const [codec, compress] of [
    ["gzip", gzipSync],
    ["br", brotliCompressSync],
    ["deflate", deflateSync],
  ]) {
    assert.deepEqual(decodeAssetBody(compress(input), codec, 1000), input);
    assert.throws(() => decodeAssetBody(compress(Buffer.alloc(10000)), codec, 100));
  }
  assert.equal(normalizeAssetType("image/jpg; charset=UTF-8"), "image/jpeg");
  assert.throws(() => decodeAssetBody(input, "unknown", 1000));
});

test("DrinkNewspaper article excludes the site logo and after-article ads", () => {
  assert.deepEqual(
    extractImages(
      `<html><img src='/logo.jpg'><div class='richContent richContent0'><div><img src='//cdn.example.com/duck.jpg'></div></div><img src='/ad.jpg'></html>`,
      "https://www.drinknewspaper.com/news/10343.html",
    ),
    ["https://cdn.example.com/duck.jpg"],
  );
});

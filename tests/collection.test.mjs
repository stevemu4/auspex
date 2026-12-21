// Synthetic provider fixtures exercise legacy count quotas; global money enforcement has its own default-on integration suites.
process.env.AUSPEX_SPEND_GATE_ENABLED = "false";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CollectionStore } from "../lib/collection/state.ts";
import {
  brands,
  brandFor,
  defaultSettings,
  dayKey,
  due,
  inactiveBrand,
  mentionsBrand,
} from "../lib/collection/config.ts";
import { parseProposal, assess } from "../lib/collection/analysis.ts";
import { canonicalUrl } from "../lib/collection/providers.ts";
import { parseFeed, saveSource } from "../lib/collection/sources.ts";
import { tick, startRun } from "../lib/collection/engine.ts";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
import { SharedArchiveRepository } from "../lib/archive/sharing.ts";
import { importItem } from "../lib/collection/import.ts";
import { effectiveXhsAccounts } from "../lib/archive/xhs-ingest.ts";
const date = dayKey(),
  cn = date.replace(/-(\d+)-(\d+)/, (_, m, d) => `年${Number(m)}月${Number(d)}日`),
  body = `喜茶宣布：桂花新品于${cn}上线。新品名为桂花新品，全国门店发售。`;
const item = () => ({
  id: "a".repeat(32),
  version: 0,
  url: "https://example.com/news",
  title: "喜茶桂花新品",
  body,
  images: [],
  brand: "heytea",
  sourceId: "search-heytea",
  sourceName: "测试来源",
  publishedAt: new Date().toISOString(),
  capturedAt: new Date().toISOString(),
  status: "queued",
  reason: "",
  attempts: 0,
  fullText: true,
});
const proposal = () => ({
  brand: "heytea",
  title: "桂花新品",
  category: "new-products",
  theme: "桂花新品",
  product: "桂花新品",
  mechanic: "",
  packaging: "",
  merch: "",
  scope: "全国门店",
  ip: "",
  quotes: { title: "喜茶桂花新品", date: `桂花新品于${cn}上线`, detail: "全国门店发售" },
  events: [{ label: "新品上市", kind: "上新", date, status: "recorded", note: "" }],
  reason: "",
  calendar: true,
});
async function setup(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "auspex-collection-"));
  try {
    const store = new FileObjectStore(dir),
      state = new CollectionStore(store, "owner"),
      repo = new BlobCaseRepository(store, "owner");
    await repo.putBrand({
      id: "heytea",
      name: "喜茶",
      aliases: ["HEYTEA"],
      category: "果茶",
      createdAt: date,
      updatedAt: date,
    });
    await fn({ store, state, repo });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
test("14 distinct brands include Luckin, exclude CoCo and avoid forest false positives", () => {
  assert.equal(new Set(brands.map((b) => b.id)).size, 14);
  for (const alias of [
    "瑞幸",
    "瑞幸咖啡",
    "Luckin Coffee",
    "LUCKINCOFFEE",
    " luckin ",
    "luckincoffee瑞幸咖啡",
  ])
    assert.equal(brandFor(alias)?.id, "luckin");
  assert.ok(inactiveBrand("CoCo都可"));
  assert.equal(mentionsBrand("树林里有新茶", "linlee"), false);
  assert.ok(mentionsBrand("LINLEE 联名", "linlee"));
});
test("schedule uses Beijing time", () => {
  assert.equal(due({ ...defaultSettings, enabled: true }, new Date("2026-10-23T01:39:00Z")), false);
  assert.equal(due({ ...defaultSettings, enabled: true }, new Date("2026-10-23T01:40:00Z")), true);
});
test("anchored full-text permits import; unanchored date or snippet requires review", () => {
  assert.equal(assess(item(), proposal(), []).state, "ready");
  const p = proposal();
  p.quotes.date = "2026年10月1日上线";
  assert.equal(assess(item(), p, []).state, "review");
  assert.equal(assess({ ...item(), fullText: false }, proposal(), []).state, "review");
});
test("missing year and report-only dates require review", () => {
  const n = item(),
    p = proposal();
  n.body = "喜茶桂花新品10月23日上线，全国门店发售";
  p.quotes.date = "10月23日上线";
  assert.equal(assess(n, p, []).state, "review");
  p.events = [{ kind: "报道", label: "媒体报道", date, status: "recorded", note: "" }];
  assert.equal(assess(n, p, []).state, "review");
});
test("business news is separate; related existing campaign requires review", () => {
  assert.equal(assess(item(), { ...proposal(), category: "business" }, []).state, "industry");
  assert.equal(
    assess(item(), proposal(), [
      { id: "old", brandName: "喜茶", title: "喜茶｜桂花新品", campaign: { events: [{ date }] } },
    ]).state,
    "review",
  );
});
test("invalid dates rejected; future execution never confirmed", () => {
  const p = proposal();
  p.events[0].date = "2026-02-31";
  assert.throws(() => parseProposal(JSON.stringify(p)));
  p.events[0].date = "2099-01-01";
  assert.equal(parseProposal(JSON.stringify(p)).events[0].status, "planned");
});
test("URLs strip tokens and disallow private address", () => {
  assert.equal(
    canonicalUrl("https://example.com/a?utm_source=x&xsec_token=secret"),
    "https://example.com/a",
  );
  assert.throws(() => canonicalUrl("http://127.0.0.1/private"));
});
test("RSS returns news, never calendar entries", () => {
  const r = parseFeed(
    '<feed><entry><title>Report</title><link href="https://example.com/filing"/><updated>2026-10-23T01:00:00Z</updated><summary>data</summary></entry></feed>',
  );
  assert.equal(r.length, 1);
  assert.equal(r[0].fullText, false);
});
test("only one worker holds lease", () =>
  setup(async ({ state }) => {
    const locks = await Promise.all([state.lease(), state.lease()]);
    assert.equal(locks.filter(Boolean).length, 1);
    await state.release(locks.find(Boolean).token);
    assert.ok(await state.lease());
  }));
test("duplicate receipt never overwrites reviewed body", () =>
  setup(async ({ state }) => {
    const a = await state.receive(item());
    await state.save(
      "items/" + a.item.id,
      { ...a.item, status: "excluded", reason: "人工排除" },
      a.item.version,
    );
    const b = await state.receive({ ...item(), body: "changed" });
    assert.ok(b.duplicate);
    assert.equal(b.item.status, "excluded");
    assert.equal(b.item.body, body);
  }));
test("ticks discover, analyze, import exactly once within budget", () =>
  setup(async ({ state, store, repo }) => {
    await state.save("settings", {
      ...defaultSettings,
      enabled: true,
      maxSearches: 1,
      maxAnalyses: 1,
      maxImages: 0,
      hour: 0,
      minute: 0,
    });
    const r = await startRun(state, true);
    await state.save("runs/" + r.id, { ...r, brandIds: ["search-heytea"] }, r.version);
    let searched = 0,
      analyzed = 0;
    const mock = {
      search: async () => {
        searched++;
        return [item()];
      },
      document: async () => ({ body, images: [] }),
      analyze: async () => {
        analyzed++;
        return proposal();
      },
      json: async () => ({}),
    };
    for (let i = 0; i < 4; i++) await tick(store, "owner", mock);
    assert.equal(searched, 1);
    assert.equal(analyzed, 1);
    assert.equal((await repo.list()).length, 1);
    const items = await state.list("items");
    assert.equal(items[0].status, "imported");
    assert.ok((await repo.get(items[0].caseId)).evidence[0].text.includes(body));
  }));
test("CoCo hidden from shared views, stored history retained", () =>
  setup(async ({ store, repo }) => {
    const c = await importItem(repo, "owner", item(), proposal(), "human");
    await repo.putBrand({
      id: "coco",
      name: "CoCo都可",
      aliases: [],
      category: "其他",
      createdAt: date,
      updatedAt: date,
    });
    await repo.save(
      { ...c, id: "coco-case", brandName: "CoCo都可", brandId: "coco", version: 0, requestId: "" },
      0,
      "coco-seed",
    );
    const view = new SharedArchiveRepository(store, "owner", "owner", true, null);
    assert.equal((await view.list()).length, 1);
    assert.equal((await view.brands()).length, 1);
    assert.ok(await repo.get("coco-case"));
  }));
test("full LINLEE archive name maps to collection identity", () => {
  assert.equal(brandFor("林里LINLEE手打柠檬茶")?.id, "linlee");
});
test("unknown publication and invented theme cannot auto-import", () => {
  assert.equal(assess({ ...item(), publishedAt: null }, proposal(), []).state, "review");
  assert.equal(assess(item(), { ...proposal(), theme: "AI杜撰主题" }, []).state, "review");
});
test("manual import cannot switch brands or turn business news into events", () =>
  setup(async ({ repo }) => {
    await assert.rejects(
      importItem(repo, "owner", item(), { ...proposal(), brand: "linlee" }, "human"),
    );
    await assert.rejects(
      importItem(repo, "owner", item(), { ...proposal(), category: "business" }, "human"),
    );
  }));
test("merging identical source preserves original title and all data", () =>
  setup(async ({ repo }) => {
    const a = await importItem(repo, "owner", item(), proposal(), "human");
    const b = await importItem(
      repo,
      "owner",
      item(),
      { ...proposal(), title: "修改后的标题" },
      "human",
      a.id,
    );
    assert.deepEqual(a, b);
    assert.equal((await repo.list()).length, 1);
  }));
test("source pause overrides environment allowlist and invalid profiles fail closed", () =>
  setup(async ({ store, state }) => {
    const env = {
      AUSPEX_XHS_ACCOUNTS: JSON.stringify({
        heytea: { brand: "喜茶", profileId: "a".repeat(24) },
        coco: { brand: "CoCo都可", profileId: "b".repeat(24) },
      }),
    };
    assert.deepEqual(Object.keys(await effectiveXhsAccounts(store, "owner", env)), ["heytea"]);
    await saveSource(state, { id: "xhs-heytea", enabled: false });
    assert.deepEqual(await effectiveXhsAccounts(store, "owner", env), {});
    await assert.rejects(
      saveSource(state, { id: "xhs-heytea", enabled: true, profileId: "invalid" }),
    );
    await saveSource(state, { id: "xhs-heytea", enabled: true, profileId: "c".repeat(24) });
    assert.equal(
      (await effectiveXhsAccounts(store, "owner", env)).heytea.profileId,
      "c".repeat(24),
    );
  }));
test("idle ticks do not accumulate lease or heartbeat history objects", () =>
  setup(async ({ store, state }) => {
    await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
    const run = await startRun(state, true);
    await state.save("runs/" + run.id, { ...run, status: "done" }, run.version);
    await tick(store, "owner");
    const before = await store.list(state.root);
    await tick(store, "owner");
    assert.deepEqual(await store.list(state.root), before);
    assert.equal(before.filter((k) => k.includes("heartbeat")).length, 0);
    assert.equal(before.filter((k) => k.includes("/lease/")).length, 0);
  }));

test("marketing items cannot be discarded as industry solely by calendar=false", () => {
  assert.equal(assess(item(), { ...proposal(), calendar: false }, []).state, "review");
});

test("terminal status uses unresolved issues, retaining recovered failure counter", () =>
  setup(async ({ state, store }) => {
    await state.save("settings", { ...defaultSettings, enabled: true });
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: [], failures: 8, backfillAt: new Date().toISOString() },
      run.version,
    );
    await tick(store, "owner", {
      json: async () => assert.fail(),
      search: async () => assert.fail(),
      analyze: async () => assert.fail(),
    });
    const done = await state.read("runs/" + run.id);
    assert.equal(done.status, "done");
    assert.equal(done.failures, 8);
    assert.equal(done.unresolvedFailures, 0);
  }));
test("manual conflict remains partial even if no new transport failures", () =>
  setup(async ({ state, store }) => {
    await state.save("settings", { ...defaultSettings, enabled: true });
    const n = await state.receive(item());
    await state.save(
      "items/" + n.item.id,
      { ...n.item, status: "review", verification: { state: "conflict", attempts: 1 } },
      n.item.version,
    );
    const run = await startRun(state, true);
    await state.save(
      "runs/" + run.id,
      { ...run, brandIds: [], backfillAt: new Date().toISOString() },
      run.version,
    );
    await tick(store, "owner", {
      json: async () => assert.fail(),
      search: async () => assert.fail(),
      analyze: async () => assert.fail(),
    });
    assert.equal((await state.read("runs/" + run.id)).status, "partial");
  }));

test("new-day source discovery is not blocked by yesterday and carries the shared inbox without resetting history", () =>
  setup(async ({ state, store }) => {
    await state.save("settings", { ...defaultSettings, enabled: true, hour: 0, minute: 0 });
    const today = await startRun(state, true);
    await state.save(
      "runs/" + today.id,
      { ...today, brandIds: ["search-heytea"], backfillAt: new Date().toISOString() },
      today.version,
    );
    const oldDate = new Date(Date.parse(date + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    await state.save("runs/" + oldDate, {
      ...today,
      id: oldDate,
      date: oldDate,
      startedAt: oldDate + "T01:40:00Z",
      status: "running",
      brandIds: [],
      cursor: 0,
      analyses: 112,
      searches: 23,
      failures: 52,
    });
    const pending = await state.receive({ ...item(), capturedAt: oldDate + "T02:00:00Z" });
    let searched = 0;
    const observed = [];
    const result = await tick(
      store,
      "owner",
      {
        search: async () => {
          searched++;
          return [];
        },
        analyze: async () => assert.fail("old backlog ran before fresh source"),
        json: async () => assert.fail(),
      },
      async (run) => observed.push({ date: run.date, status: run.status }),
    );
    assert.equal(result.step, "source");
    assert.equal(searched, 1);
    const old = await state.read("runs/" + oldDate);
    assert.equal(old.status, "partial");
    assert.equal(old.analyses, 112);
    assert.equal(old.searches, 23);
    assert.equal(old.failures, 52);
    assert.match(old.message, /跨日续接/);
    assert.ok(old.finishedAt);
    assert.equal((await state.read("items/" + pending.item.id)).status, "queued");
    assert.equal((await state.read("runs/" + today.id)).searches, 1);
    assert.ok(observed.some((x) => x.date === oldDate && x.status === "partial"));
  }));
test("PRD-02 imported candidates require source text and explicit confirmation", () =>
  setup(async ({ repo }) => {
    const { caseToBriefForm } = await import("../lib/archive/workbench.ts");
    const c = await importItem(
      repo,
      "owner",
      item(),
      { ...proposal(), mechanic: "完全没有提到的优惠" },
      "human",
    );
    const product = c.facts.find((f) => f.key === "产品");
    assert.ok(product);
    assert.deepEqual(product.evidenceIds, [c.evidence[0].id]);
    assert.ok(!c.facts.some((f) => f.key === "机制"));
    assert.deepEqual(Object.keys(caseToBriefForm(c)), ["brand", "project"]);
    product.confirmedBy = "editor";
    const form = caseToBriefForm(c);
    assert.match(form.campaign, /原文：.*桂花新品/);
    assert.ok(form.campaign.includes(c.evidence[0].observedAt));
  }));

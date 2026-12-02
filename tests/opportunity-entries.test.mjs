import test from "node:test";
import assert from "node:assert/strict";
import { listEntries, saveEntry } from "../lib/opportunities/entries.ts";
import { compareMetrics } from "../lib/opportunities/metrics.ts";
const owner = { ownerId: "workspace-owner", canEdit: true, policy: null };
function memory() {
  const m = new Map();
  return {
    async get(k) {
      return m.get(k) ?? null;
    },
    async put(k, v, only) {
      if (only && m.has(k)) throw Error("EXISTS");
      m.set(k, v);
    },
    async list(p) {
      return [...m.keys()].filter((k) => k.startsWith(p));
    },
  };
}
const storeFields = {
  name: "验证门店",
  city: "广州",
  address: "本地功能测试",
  sourceTitle: "测试用来源",
  sourceUrl: "https://example.com/store",
};
test("team opportunities respect selection, workspace and editor permission", async () => {
  const store = memory();
  await saveEntry(store, owner, "stores", "s1", storeFields, 0);
  assert.equal((await listEntries(store, owner, "stores")).length, 1);
  const selected = { ...owner, canEdit: false, policy: { selection: "selected", caseIds: [] } };
  assert.deepEqual(await listEntries(store, selected, "stores"), []);
  assert.deepEqual(await listEntries(store, { ...owner, ownerId: "other" }, "stores"), []);
  assert.equal(
    (await listEntries(store, { ...selected, policy: { selection: "all", caseIds: [] } }, "stores"))
      .length,
    1,
  );
  await assert.rejects(
    saveEntry(store, selected, "stores", "s2", storeFields, 0),
    /ARCHIVE_READ_ONLY/,
  );
});
test("concurrent updates and retries preserve the winning version", async () => {
  const db = memory(),
    first = await saveEntry(db, owner, "stores", "s", storeFields, 0);
  assert.deepEqual(first, await saveEntry(db, owner, "stores", "s", storeFields, 0));
  const results = await Promise.allSettled(
    ["甲", "乙"].map((name) => saveEntry(db, owner, "stores", "s", { ...storeFields, name }, 1)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const list = await listEntries(db, owner, "stores");
  assert.equal(list.length, 1);
  assert.equal(list[0].version, 2);
  await assert.rejects(
    saveEntry(db, owner, "stores", "s", { ...storeFields, name: "后来者" }, 1),
    /VERSION_CONFLICT/,
  );
});
test("invalid evidence URL, unknown data and reversed dates are rejected", async () => {
  const db = memory();
  for (const extra of [
    { sourceUrl: "javascript:void(0)" },
    { sourceUrl: "https://user:pass@example.com/" },
    { privateKey: "accidental" },
  ])
    await assert.rejects(saveEntry(db, owner, "stores", "s", { ...storeFields, ...extra }, 0));
  await assert.rejects(
    saveEntry(
      db,
      owner,
      "events",
      "e",
      {
        title: "活动",
        city: "广州",
        kind: "展会",
        startDate: "2026-12-10",
        endDate: "2026-12-09",
        venue: "展厅",
        audience: "观众",
        sourceTitle: "官方公告",
        sourceUrl: "https://example.com",
      },
      0,
    ),
  );
});
test("metrics with equal numbers retain units and reporting conditions", () => {
  const base = {
    metric: "产品销量",
    value: "2000000",
    qualifier: "超过",
    window: "7 天",
    coverage: "品牌整体",
    scope: "所有参与门店",
  };
  assert.match(compareMetrics(base, { ...base, metric: "内容互动" }), /指标不同/);
  assert.match(compareMetrics(base, { ...base, window: "3 天" }), /窗口不同/);
  assert.match(compareMetrics(base, { ...base, scope: "未披露" }), /范围不同/);
  assert.match(compareMetrics(base, base), /约数或下限/);
  assert.match(
    compareMetrics(
      { ...base, qualifier: "等于" },
      { ...base, value: "2000005", qualifier: "等于" },
    ),
    /高 5 杯/,
  );
});

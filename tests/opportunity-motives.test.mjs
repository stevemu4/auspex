import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  filterMotiveEntries,
  getMotiveEntries,
  motiveStatuses,
  motiveTopics,
  motiveValidationError,
} from "../lib/opportunities/motives-data.ts";
import { motiveRecords, publishedMotives } from "../lib/opportunities/motives-seeds.ts";

const published = motiveRecords([], true);
const fields = { ...published[0].fields };
const allowed = {
  id: "folder/selected",
  title: "可见案卷",
  imported: { datasetId: "auspex-tea-history-2024-2025", externalId: "LL-24-d7667827" },
};

test("curated evidence covers each motive and each evidence class, with sources and separate hypotheses", () => {
  assert.equal(new Set(published.map((r) => r.id)).size, published.length);
  assert.deepEqual(new Set(published.map((r) => r.fields.topic)), new Set(motiveTopics));
  assert.deepEqual(new Set(published.map((r) => r.fields.status)), new Set(motiveStatuses));
  for (const entry of published) {
    assert.equal(motiveValidationError(entry.fields), "");
    assert.notEqual(entry.fields.fact, entry.fields.interpretation);
  }
});
test("only selected case-linked evidence reaches the restricted browser, and only the visible archive id is linked", () => {
  assert.deepEqual(motiveRecords([], false), []);
  const visible = motiveRecords([allowed], false);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].id, published[0].id);
  assert.equal(visible[0].linkedCase.href, "/c/folder%2Fselected");
  assert.doesNotMatch(JSON.stringify(visible), /奈雪|重庆晚报|LL-24-d7667827/);
  assert.deepEqual(
    motiveRecords(
      [{ ...allowed, imported: { ...allowed.imported, datasetId: "unrelated" } }],
      false,
    ),
    [],
  );
  assert.equal(motiveRecords([allowed], true).filter((r) => r.linkedCase).length, 1);
  assert.equal(
    published.every((r) => !r.linkedCase),
    true,
  );
});
test("client modules have no import path to the full research collection", async () => {
  for (const file of [
    "../app/opportunities/motives-panel.tsx",
    "../lib/opportunities/motives-data.ts",
  ]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /motives-seeds|socialbeta\.com/);
  }
});
test("saved edits replace the same seed id, new records join all filters, unavailable case links stay hidden", () => {
  const edited = {
    id: published[0].id,
    fields: { ...fields, title: "更正后的观察", caseId: allowed.id },
  };
  const newRecord = {
    id: "new",
    fields: { ...fields, status: "参与阻力", title: "新纪录", sourceTitle: "来源 A" },
  };
  const entries = getMotiveEntries(
    published,
    [
      edited,
      newRecord,
      { id: "bad", fields: { ...fields, sourceUrl: "javascript:void(0)" } },
      { id: "hidden", fields: { ...fields, caseId: "hidden case" } },
    ],
    [allowed],
  );
  assert.equal(entries.length, published.length + 1);
  assert.equal(entries.filter((r) => r.id === edited.id).length, 1);
  assert.equal(entries[0].fields.title, edited.fields.title);
  assert.equal(entries[0].team, true);
  assert.equal(entries[0].linkedCase.id, allowed.id);
  assert.deepEqual(
    filterMotiveEntries(entries, "主动换鸭", "参与阻力", "  来源 A  ").map((x) => x.id),
    ["new"],
  );
  assert.equal(filterMotiveEntries(entries, "跨店", "参与阻力", "").length, 0);
  assert.equal(filterMotiveEntries(entries, "", "", "可见案卷").length, 1);
});
test("sources, evidence types and the reporting date are checked before saving", () => {
  for (const sourceUrl of [
    "",
    "javascript:alert(1)",
    "https://user:pass@news.example/path",
    "/relative",
    "https://bad.example/a b",
  ])
    assert.ok(motiveValidationError({ ...fields, sourceUrl }));
  for (const sourceDate of ["2025-02-29", "2024-13-01", "2024-2-2"])
    assert.ok(motiveValidationError({ ...fields, sourceDate }));
  assert.equal(motiveValidationError({ ...fields, sourceDate: "2024-02-29" }), "");
  for (const [key, value] of [
    ["topic", "其他"],
    ["status", "复购率"],
    ["interpretation", ""],
    ["fact", " "],
    ["title", "字".repeat(101)],
  ])
    assert.ok(motiveValidationError({ ...fields, [key]: value }));
  assert.ok(publishedMotives.every((r) => typeof r.fields.sourceUrl === "string"));
});

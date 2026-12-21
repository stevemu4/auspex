import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { companyReader } from "../lib/collection/company-page.ts";
import { pageItems, views } from "../lib/collection/pagination.ts";
import { collectionCounts } from "../lib/collection/counts.ts";
test("AR-04 SQL matches every view, delegated exclusions, owner scope and page clamp", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create table auspex_objects(namespace text, object_key text,payload json,primary key(namespace,object_key));create table auspex_object_heads(namespace text, head_key text,object_key text, primary key(namespace,head_key))",
    );
    const prefix = "collection-v1/me/items/";
    const items = Array.from({ length: 220 }, (_, i) => ({
      id: i.toString(16).padStart(6, "0"),
      capturedAt: "2026-03-01",
      status: ["review", "error", "queued", "excluded", "imported", "industry", "review"][i % 7],
      verification: i === 4 ? null : { state: ["waiting", "conflict", "applying"][i % 3] },
      imageState: i % 10 ? "" : "delegated",
    }));
    await db.query(
      "insert into auspex_objects select 'company_stage',$1::text||(v->>'id')||'/0000000001.json',v from json_array_elements($2::json) v",
      [prefix, JSON.stringify(items)],
    );
    await db.exec(
      "insert into auspex_objects values ('company_stage','collection-v1/other/items/a/0000000001.json','{}');insert into auspex_object_heads select namespace,left(object_key,-15),object_key from auspex_objects",
    );
    const reader = companyReader(async (sql, args) => (await db.query(sql, args)).rows);
    for (const view of views)
      for (const page of [1, 2, 100]) {
        assert.deepEqual(await reader.page(prefix, view, page), {
          ...pageItems(items, view, page),
          totalItems: items.length,
          counts: collectionCounts(items),
        });
      }
    assert.equal((await reader.candidates(prefix, false)).length, 220);
    await db.exec(
      "delete from auspex_object_heads where head_key like 'collection-v1/me/%' and head_key not like '%/000004/'",
    );
    assert.equal((await reader.candidates(prefix, false)).length, 0);
    assert.equal((await reader.candidates(prefix, true)).length, 1);
    const item = { ...items[4], status: "queued", verification: null };
    const key = prefix + item.id + "/0000000002.json";
    await db.query("insert into auspex_objects values ('company_stage',$1,$2::json)", [
      key,
      JSON.stringify(item),
    ]);
    await db.query("update auspex_object_heads set object_key=$1 where head_key=$2", [
      key,
      prefix + item.id + "/",
    ]);
    assert.deepEqual((await reader.page(prefix, "automatic", 1)).items, [item]);
    await db.query("delete from auspex_objects where object_key=$1", [key]);
    await assert.rejects(reader.page(prefix, "automatic", 1), /INVALID/);
  } finally {
    await db.close();
  }
});
test("AR-04/11 measure cold, warm and broken company reads without disclosing keys", async () => {
  const { storeTelemetrySnapshot, resetStoreTelemetry } = await import(
    "../lib/archive/telemetry.ts"
  );
  resetStoreTelemetry();
  const prefix = "collection-v1/privateOwner/items/";
  const object_key = prefix + "a/0000000001.json";
  const row = { object_key, id: "a", capturedAt: "2026-03-01", status: "imported" };
  const responses = [[row], [{ manifest: object_key }], [{ manifest: object_key }]];
  const reader = companyReader(async () => {
    if (responses.length) return responses.shift();
    throw Error("offline");
  });
  assert.deepEqual(await reader.candidates(prefix, false), []);
  assert.deepEqual(await reader.candidates(prefix, false), []);
  await assert.rejects(reader.page(prefix, "all", 1), /offline/);
  const { operations } = storeTelemetrySnapshot();
  assert.equal(operations["rpc.collection-items.collectionMetadata"].rows, 1);
  assert.equal(operations["rpc.collection-items.collectionHeads"].calls, 2);
  assert.equal(operations["rpc.collection-items.collectionPage"].errors, 1);
  assert.doesNotMatch(JSON.stringify(operations), /privateOwner/);
});

test("AR-04 legacy JSON with escaped NUL survives cold and incremental metadata lookup", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create table auspex_objects(namespace text, object_key text,payload json,primary key(namespace,object_key));create table auspex_object_heads(namespace text,head_key text,object_key text,primary key(namespace,head_key))",
    );
    const prefix = "collection-v1/me/items/";
    const reader = companyReader(async (sql, args) => (await db.query(sql, args)).rows);
    for (const [index, state] of ["waiting", "conflict"].entries()) {
      const item = {
        id: "a",
        capturedAt: "2026-03-01",
        status: "review",
        body: "a\u0000b and literal \\u0000",
        verification: { state },
      };
      const key = prefix + "a/000000000" + (index + 1) + ".json";
      await db.query("insert into auspex_objects values ('company_stage',$1,$2::json)", [
        key,
        JSON.stringify(item),
      ]);
      await db.query(
        "insert into auspex_object_heads values ('company_stage',$1,$2) on conflict(namespace,head_key) do update set object_key=excluded.object_key",
        [prefix + "a/", key],
      );
      const result = await reader.page(prefix, state, 1);
      assert.deepEqual(result.items, [item]);
      assert.equal(result.counts[state], 1);
      assert.deepEqual(await reader.candidates(prefix, false), [item]);
    }
  } finally {
    await db.close();
  }
});

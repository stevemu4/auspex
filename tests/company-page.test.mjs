import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pageSql, pageResult } from "../lib/collection/company-page.ts";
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
      verification: { state: ["waiting", "conflict", "applying"][i % 3] },
      imageState: i % 10 ? "" : "delegated",
    }));
    await db.query(
      "insert into auspex_objects select 'company_stage',$1::text||(v->>'id')||'/0000000001.json',v from json_array_elements($2::json) v",
      [prefix, JSON.stringify(items)],
    );
    await db.exec(
      "insert into auspex_objects values ('company_stage','collection-v1/other/items/a/0000000001.json','{}');insert into auspex_object_heads select namespace,left(object_key,-15),object_key from auspex_objects",
    );
    for (const view of views)
      for (const page of [1, 2, 100]) {
        const res = await db.query(pageSql, ["company_stage", prefix, view, page]);
        assert.deepEqual(pageResult(res.rows[0], view, page), {
          ...pageItems(items, view, page),
          totalItems: items.length,
          counts: collectionCounts(items),
        });
      }
  } finally {
    await db.close();
  }
});

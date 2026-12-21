import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { slotSql, refundSql } from "../lib/archive/company-quota.ts";
import { reserveQuota, refundQuota } from "../lib/archive/quota.ts";
import { maintenanceStore } from "../lib/archive/maintenance.ts";
test("BE-03 SQL honors legacy slots, retries, scope, refunds, maintenance and a daily cap", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create table auspex_objects(namespace text,object_key text,payload json,primary key(namespace,object_key))",
    );
    const root = "archive-v1/editor/quota/ingest/2026-12-21";
    let calls = 0;
    const store = {
      quotaSlot: async (root, id, limit, refund) => {
        calls++;
        const args = ["company_stage", root + "/slots/", id, root + "/refunds/"];
        if (refund) return db.query(refundSql, [...args.slice(0, 3), args[3] + id + ".json"]);
        return (await db.query(slotSql, [...args, limit])).rows[0].state === "ok";
      },
    };
    await db.query("insert into auspex_objects values('company_stage',$1,$2)", [
      root + "/slots/00000.json",
      JSON.stringify({ requestId: "old" }),
    ]);
    assert.ok((await reserveQuota(store, root, "old", 1)).allowed);
    const start = performance.now();
    const results = await Promise.all(
      Array.from({ length: 85 }, (_, i) => reserveQuota(store, root, "r" + i, 80)),
    );
    console.log("85 SQL requests ms", Math.round(performance.now() - start));
    assert.equal(results.filter((r) => r.allowed).length, 79);
    assert.equal(calls, 86);
    await refundQuota(store, root, "missing");
    assert.equal((await reserveQuota(store, root, "new", 80)).allowed, false);
    await refundQuota(store, root, "old");
    await refundQuota(store, root, "old");
    assert.ok((await reserveQuota(store, root, "new", 80)).allowed);
    assert.ok(!(await reserveQuota(store, root, "more", 80)).allowed);
    assert.ok((await reserveQuota(store, root + "2", "new", 1)).allowed);
    await assert.rejects(
      reserveQuota(
        maintenanceStore(store, { AUSPEX_ARCHIVE_MAINTENANCE: "1" }),
        root,
        "blocked",
        80,
      ),
      /MAINTENANCE/,
    );
  } finally {
    await db.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localUsage, updateLimit, usageDay } from "../lib/archive/xhs-usage.ts";

test("company quota uses Shanghai dates, actual detail reads, and concurrent edit protection", () => {
  const dir = mkdtempSync(join(tmpdir(), "xhs-quota-"));
  const file = join(dir, "usage.db");
  try {
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE xhs_quota(id INTEGER PRIMARY KEY,daily_limit INTEGER);
      INSERT INTO xhs_quota VALUES(1,26);
      CREATE TABLE detail_opens(day TEXT PRIMARY KEY,count INTEGER);
      INSERT INTO detail_opens VALUES('2026-12-03',3),('2026-12-04',26);
      CREATE TABLE runs(started_at TEXT,finished_at TEXT,mode TEXT,new_notes INTEGER,pushed INTEGER,error TEXT,id INTEGER);
      INSERT INTO runs VALUES('2026-12-03T16:00:00.000Z',NULL,'once',0,0,NULL,1),('2026-12-03T15:59:59.999Z','2026-12-03T16:00:01.000Z','scheduled',1,1,NULL,2)`);
    db.close();
    const day = "2026-12-04",
      report = localUsage("2026-12-03", day, file);
    assert.deepEqual(
      [report.used, report.todayUsed, report.remaining, report.runs.length, report.runs[0].manual],
      [3, 26, 0, 1, false],
    );
    assert.equal(localUsage(day, day, file).runs[0].manual, true);
    updateLimit(40, 26, file);
    assert.equal(localUsage(day, day, file).remaining, 14);
    assert.throws(() => updateLimit(90, 26, file), /VERSION_CONFLICT/);
    updateLimit(0, 40, file);
    assert.equal(localUsage(day, day, file).todayUsed, 26);
    assert.throws(() => updateLimit(-1, 0, file), /INVALID_FIELDS/);
    assert.throws(() => usageDay("2026-02-31", day), /INVALID_FIELDS/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

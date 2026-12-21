import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../companions/xhs-watch/src/store.ts";
import { readBrandBoard, topicFor } from "../lib/archive/xhs-board.ts";

test("官号看板保留主页的原始精度、截断日与独立账号，兼容旧巡检库", () => {
  const dir = mkdtempSync(join(tmpdir(), "xhs-board-"));
  const file = join(dir, "xhs.db");
  const db = new Store(file);
  try {
    const save = (at, raw) => db.recordFollowers("a".repeat(24), "heytea", "喜茶", at, raw);
    save("2026-10-01T00:00:00Z", "8万+");
    save("2026-10-02T00:00:00Z", "81.2万");
    save("2026-12-03T02:00:00Z", "812,400");
    save("2026-12-03T02:00:00Z", "812,400");
    save("2026-12-03T03:00:00Z", "暂无");
    save("2026-12-03T16:00:00Z", "9亿");
    const board = readBrandBoard("2026-12-03", file);
    assert.deepEqual(
      board.samples.map((s) => s.raw),
      ["81.2万", "812,400"],
    );
    for (const sample of board.samples) {
      assert.equal(Object.getPrototypeOf(sample), Object.prototype);
    }
    assert.deepEqual(board.brands, ["喜茶"]);
    db.db.exec("DROP TABLE profile_samples");
    assert.deepEqual(readBrandBoard("2026-12-03", file).samples, []);
    assert.equal(topicFor("会员限定联名周边", ["上新"]), "联名合作");
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("AR-09 board and collector share the existing cap, including zero and exhausted days", async () => {
  const { revisitSlots, revisitStatus } = await import(
    "../companions/xhs-watch/src/revisit-budget.ts"
  );
  assert.deepEqual([0, 80, 92, 93, 120].map(revisitSlots), [0, 0, 0, 1, 10]);
  assert.match(revisitStatus(80, 0), /未分配/);
  assert.match(revisitStatus(120, 120), /已用完/);
  assert.match(revisitStatus(120, 119), / 1 篇/);
  assert.match(revisitStatus(120, 0), / 10 篇/);
  assert.match(revisitStatus(null, 0), /未知/);
});

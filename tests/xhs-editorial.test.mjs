import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../companions/xhs-watch/src/store.ts";
import { readBrandBoard, sameCheck } from "../lib/archive/xhs-board.ts";
import {
  freshness,
  captureHours,
  fanChange,
  signals,
  comparableRatios,
} from "../lib/archive/xhs-metrics.ts";
import { buildPitches } from "../lib/archive/xhs-pitches.ts";
const end = "2026-12-11";
const reference = {
  id: "a",
  brand: "蜜雪冰城",
  title: "盗墓笔记活动攻略来了！现场解答",
  topic: "联名合作",
  tags: ["联名周边"],
  excerpt: "",
  at: "2026-12-11T07:06:00Z",
  published: "2026-12-11T02:00:00Z",
  precision: "exact",
  scheduled: true,
  known: true,
  status: "ok",
  likes: 100,
  collects: 79,
  comments: 5,
};
const archived = {
  ...reference,
  id: "b",
  brand: "瑞幸咖啡",
  title: "区域限定！齐白石画作衍生周边上线",
  topic: "周边文创",
  tags: [],
  status: "skipped_old",
  published: "2025-01-03T00:00:00Z",
};
test("同日入库：新帖驱动拍法，历史补录只给案例；发布时间精度约束热度", () => {
  assert.equal(freshness(archived, end), "历史补录");
  assert.equal(freshness({ ...archived, published: null }, end), "历史补录");
  assert.equal(freshness({ ...reference, published: null }, end), "疑似新发 · 待核");
  assert.equal(captureHours({ ...reference, precision: "day" }), null);
  assert.ok(signals(reference).includes("周边文创"));
  const pitch = buildPitches([reference, archived], end, ["merch", "store"], new Map());
  assert.equal(pitch.cards.length, 1);
  assert.equal(pitch.cases[0].ref.id, "b");
  assert.match(pitch.cases[0].idea, /城市/);
  assert.deepEqual(pitch.cards[0].missing, []);
  assert.match(pitch.cards[0].steps[0], /店员/);
  assert.match(pitch.cards[0].signal, /互动尚早/);
  const guide = { ...reference, title: "周边领取攻略", tags: [], excerpt: "" };
  assert.notDeepEqual(
    buildPitches([guide], end, [], new Map()).cards[0].steps,
    pitch.cards[0].steps,
  );
});
test("粉丝精度、同品牌比较、缺失互动与零中位数", () => {
  assert.equal(fanChange("12.9万", "12.9万"), "主页显示值持平");
  assert.match(fanChange("81.2万", "810,000"), /810,000/);
  assert.match(fanChange("8万+", "9万+"), /待确认/);
  assert.equal(fanChange("1,125", "1,000"), "减少 125 人");
  const sample = (id, v) => ({
    ...reference,
    id,
    at: "2026-12-11T12:00:00Z",
    likes: v,
    comments: 0,
    collects: 0,
  });
  assert.equal(
    comparableRatios([sample("a", 10), sample("b", 20), sample("c", 30), sample("d", 60)], end).get(
      "d",
    ),
    3,
  );
  assert.equal(
    comparableRatios([sample("a", 0), sample("b", 0), sample("c", 0), sample("d", 60)], end).get(
      "d",
    ),
    undefined,
  );
  assert.equal(
    comparableRatios(
      [sample("a", 0), sample("b", 8), { ...sample("c", 5), comments: null }, sample("d", 60)],
      end,
    ).size,
    0,
  );
});
test("最近定时巡检独立于补录；快照按该轮边界与账号读取，旧库正常降级", () => {
  const dir = mkdtempSync(join(tmpdir(), "auspex-editorial-")),
    file = join(dir, "xhs.db"),
    db = new Store(file);
  try {
    const run = db.startRun("scheduled", "2026-12-11T07:00:00.000Z");
    db.finishRun(run, {
      finishedAt: "2026-12-11T07:11:55.474Z",
      accountsOk: 13,
      accountsFailed: 0,
      newNotes: 11,
      pushed: 11,
      error: null,
    });
    db.db.prepare("INSERT INTO run_unread_brands VALUES(?,?)").run(run, "测试官号");
    db.startRun("history-recovery", "2026-12-11T07:45:00.000Z");
    const save = (c, t) => db.recordFollowers(c.repeat(24), c, c, t, "12.9万");
    save("a", "2026-09-02T00:00:00Z");
    save("a", "2026-09-03T00:00:00Z");
    save("b", "2026-09-02T00:00:00Z");
    save("a", "2026-12-11T07:03:00Z");
    save("b", "2026-12-11T07:28:00Z");
    const board = readBrandBoard(end, file);
    assert.equal(board.scheduled.ok, 13);
    assert.deepEqual(board.unreadBrands[board.scheduled.start], ["测试官号"]);
    db.db.exec("DROP TABLE run_unread_brands");
    assert.deepEqual(readBrandBoard(end, file).unreadBrands, {});
    assert.equal(board.latestOther.mode, "history-recovery");
    assert.equal(board.sampleCount, 1);
    assert.equal(board.samples.filter((s) => s.profile === "a".repeat(24)).length, 2);
    const receipt = {
      finishedAt: "2026-12-11T07:11:55.526Z",
      accountsChecked: 13,
      newNotes: 11,
      pushed: 11,
    };
    assert.ok(sameCheck(board.scheduled, receipt));
    assert.ok(!sameCheck(board.scheduled, { ...receipt, newNotes: 0 }));
    db.db.exec(
      "DROP TABLE runs; DROP TABLE profile_samples; DROP TABLE detail_opens; DROP TABLE xhs_quota;",
    );
    const old = readBrandBoard(end, file);
    assert.equal(old.scheduled, null);
    assert.equal(old.opens, null);
    assert.equal(old.sampleCount, null);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("单品牌互动尚早仅观察，缺条件等待，额外的同类品牌可支持执行", () => {
  const ready = ["merch", "store"];
  const pitch = (notes, assets) =>
    buildPitches(notes, end, assets, new Map()).cards.find((c) => c.ref.id === reference.id);
  assert.equal(pitch([reference], ready).decision, "先观察");
  assert.equal(pitch([reference], []).decision, "等条件");
  const extra = {
    ...reference,
    id: "c",
    brand: "喜茶",
    published: "2026-12-10T02:00:00Z",
    title: "周边领取攻略",
  };
  assert.equal(pitch([reference, extra], ready).decision, "本周执行");
  assert.match(pitch([reference], ready).because, /现场解答/);
});
test("点赞日增只比较同帖连续两天最后一次读数", () => {
  const dir = mkdtempSync(join(tmpdir(), "auspex-trends-")),
    file = join(dir, "test.db");
  const store = new Store(file);
  try {
    const put = store.db.prepare("INSERT INTO note_like_samples VALUES(?,?,?,?,?)");
    for (const [id, d, v] of [
      ["a", 8, "99"],
      ["a", 10, "100"],
      ["a", 11, "115"],
      ["b", 10, "99"],
      ["c", 11, "85"],
    ])
      put.run(id, "林里", "林里", "2026-12-" + String(d).padStart(2, "0") + "T02:00:00Z", v);
    put.run("a", "林里", "林里", "2026-12-10T07:00:00Z", "110");
    assert.deepEqual(readBrandBoard(end, file).likeDays, [
      { brand: "林里", date: end, change: 5, paired: 1, approx: 0 },
    ]);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("粉丝精度范围按一致显示规则估计，保留下限和混合精度", async () => {
  const { precisionChange } = await import("../lib/archive/xhs-metrics.ts");
  assert.deepEqual(precisionChange("12.9万", "13.0万"), { delta: 1000, low: 1, high: 1999 });
  assert.deepEqual(precisionChange("81.2万", "812,400"), { delta: 400, low: -599, high: 900 });
  assert.equal(precisionChange("12万+", "13万"), null);
});
test("FE-04 PRD-06 Monday expires confirmations and a pending second brand cannot promote a pitch", async () => {
  const { pitchWeek } = await import("../lib/archive/xhs-pitches.ts");
  assert.equal(pitchWeek("2026-12-13"), "2026-12-07");
  assert.equal(pitchWeek("2026-12-14"), "2026-12-14");
  const other = { ...reference, id: "other", brand: "测试品牌" };
  const pitch = (n) => buildPitches([reference, n], end, ["merch", "store"], new Map()).cards[0];
  assert.equal(pitch({ ...other, published: null }).eligible, false);
  assert.equal(pitch({ ...other, status: "failed" }).eligible, false);
  assert.equal(pitch(other).eligible, true);
});
test("AR-02 hot media index is invalidated on replacement and removal", async () => {
  const { readApprovedHistoryPhoto } = await import("../lib/archive/xhs-history.ts");
  const { writeFileSync, mkdirSync, unlinkSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const root = mkdtempSync(join(tmpdir(), "media-index-"));
  try {
    const key = createHash("sha256").update("fixture").digest("hex") + ".png",
      path = join(root, "index.json");
    mkdirSync(join(root, "files"));
    writeFileSync(join(root, "files", key), "fixture");
    writeFileSync(
      path,
      JSON.stringify({
        byNote: { ["a".repeat(24)]: [{ key, position: 1, width: 1, height: 1, kind: "preview" }] },
      }),
    );
    assert.ok(readApprovedHistoryPhoto(key, root));
    assert.ok(readApprovedHistoryPhoto(key, root));
    writeFileSync(path, '{"byNote":{}}');
    assert.equal(readApprovedHistoryPhoto(key, root), null);
    unlinkSync(path);
    assert.equal(readApprovedHistoryPhoto(key, root), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

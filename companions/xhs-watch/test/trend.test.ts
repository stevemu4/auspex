import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/store.ts";
import { recordLikes, revisits, cleanComment, termCounts } from "../src/trend-store.ts";
test("主页点赞写入幂等，不动详情额度；定点回采仅返回重点官号有依据的时间窗", () => {
  const s = new Store(":memory:", 120),
    now = "2026-12-11T11:00:00.000Z";
  try {
    const id = "a".repeat(24);
    for (let i = 0; i < 2; i++)
      recordLikes(
        s.db,
        "b".repeat(24),
        "林里",
        [
          { noteId: id, likes: "1.2万" },
          { noteId: "c".repeat(24), likes: null },
        ],
        now,
      );
    assert.equal(s.db.prepare("select count(*) n from note_like_samples").get()?.n, 1);
    assert.equal(s.detailOpens("2026-12-11"), 0);
    for (const [letter, account, t] of [
      ["a", "linlee", "2026-12-10T07:00:00Z"],
      ["b", "heytea", "2026-12-08T07:00:00Z"],
      ["c", "other", "2026-12-10T07:00:00Z"],
    ]) {
      s.saveNote({
        noteId: letter.repeat(24),
        account,
        brand: account,
        url: "https://www.xiaohongshu.com/explore/" + letter.repeat(24),
        title: "样本",
        body: "样本",
        tags: [],
        images: [],
        publishedRaw: "",
        publishedAt: t,
        precision: "exact",
        likes: 1,
        collects: 0,
        comments: 0,
        firstSeenAt: t,
        pushedAt: t,
        pushStatus: "ok",
      });
    }
    assert.deepEqual(
      revisits(s.db, now, 10)
        .map((r) => r.hour)
        .sort(),
      [24, 72],
    );
    s.db.prepare("INSERT INTO note_snapshots VALUES(?,?,?,?,?,?)").run(id, 24, now, 1, 1, 1);
    assert.deepEqual(
      revisits(s.db, now, 10).map((r) => r.hour),
      [72],
    );
    assert.equal(cleanComment("回复 用户：@小明 去哪家店 https://example.com/a"), "去哪家店");
  } finally {
    s.close();
  }
});

test("高频词只保留预定义产品词汇，每条评论内去重", () => {
  assert.deepEqual(termCounts(["门店门店 哪里有", "我想买杯套", "完全无关的文本"]), [
    { term: "门店", count: 1 },
    { term: "杯套", count: 1 },
  ]);
});

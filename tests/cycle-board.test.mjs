import test from "node:test";
import assert from "node:assert/strict";
import { accountBoard, emptyBoard, mergeBoard, visibleBoard } from "../lib/packaging/board.ts";
const visible = new Set(["a", "b"]);
const v = (...ids) => ({ ...emptyBoard(), ids });
test("不同标签页同时收藏不丢失，撤权隐藏、恢复重新可见", async () => {
  const map = new Map(),
    store = {
      list: async () => [...map.keys()],
      get: async (k) => map.get(k),
      put: async (k, x) => {
        if (map.has(k)) throw Error("collision");
        map.set(k, x);
      },
    };
  await Promise.all(
    ["a", "b"].map((id) => accountBoard(store, "user/", visible, { base: v(), desired: v(id) })),
  );
  assert.deepEqual((await accountBoard(store, "user/", new Set(["b"]))).sheet.ids, ["b"]);
  assert.equal((await accountBoard(store, "user/", visible)).sheet.ids.length, 2);
  assert.throws(() => mergeBoard(v(), v(), v("forbidden"), visible), /FORBIDDEN/);
});
test("相同备注冲突不覆盖，隐藏条目的备注不返回", () => {
  const x = { ...v("a"), notes: { a: "旧版本" } };
  assert.throws(
    () => mergeBoard(x, v("a"), { ...v("a"), notes: { a: "新版本" } }, visible),
    /VERSION_CONFLICT/,
  );
  assert.deepEqual(visibleBoard(x, new Set()).notes, {});
  assert.throws(() => mergeBoard(v(), v(), v("__proto__"), visible));
});

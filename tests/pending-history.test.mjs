import test from "node:test";
import assert from "node:assert/strict";
import { historyQueue } from "../app/workbench/pending-history.ts";
test("two tabs and a delayed history receipt retain unacknowledged items and isolate accounts", () => {
  const data = new Map([["pending.a", '[{"id":"legacy"}]']]);
  const storage = {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i],
    getItem: (k) => data.get(k),
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
  const a = historyQueue(storage, "pending.a"),
    b = historyQueue(storage, "pending.a"),
    c = historyQueue(storage, "pending.b");
  a.put({ id: "first" });
  const sent = a.list();
  b.put({ id: "second" });
  c.put({ id: "first" });
  a.acknowledge(new Set(sent.map((x) => x.id)));
  assert.deepEqual(a.list(), [{ id: "second" }]);
  assert.deepEqual(c.list(), [{ id: "first" }]);
});
test("malformed history never hides unrelated drafts or overwrites the original bytes", () => {
  const data = new Map([
    ["q", "[invalid"],
    ["q:bad", "{"],
    ["q:ok", '{"id":"ok"}'],
  ]);
  const q = historyQueue(
    {
      get length() {
        return data.size;
      },
      key: (i) => [...data.keys()][i],
      getItem: (k) => data.get(k),
      setItem: () => assert.fail(),
      removeItem: (k) => data.delete(k),
    },
    "q",
  );
  assert.deepEqual(q.list(), [{ id: "ok" }]);
  q.acknowledge(new Set(["ok"]));
  assert.deepEqual([...data.values()], ["[invalid", "{"]);
});

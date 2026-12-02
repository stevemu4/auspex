import test from "node:test";
import assert from "node:assert/strict";
import { CollectionStore } from "../lib/collection/state.ts";
import { maintenanceStore } from "../lib/archive/maintenance.ts";
test("complete cloud listings select latest immutable versions without trusting stale heads", async () => {
  const prefix = "collection-v1/u/items/",
    values = new Map([
      [prefix + "a/0000000001.json", { id: "a", version: 1 }],
      [prefix + "a/0000000002.json", { id: "a", version: 2 }],
      [prefix + "a/head.json", { version: 1 }],
      [prefix + "b/0000000001.json", { id: "b", version: 1 }],
      [prefix + "orphan/head.json", { version: 9 }],
      [prefix + "b/nested/0000000003.json", { id: "wrong", version: 3 }],
    ]),
    reads = [];
  const base = {
      completeListings: true,
      list: async () => [...values.keys()].reverse(),
      get: async (k) => {
        reads.push(k);
        return values.get(k) ?? null;
      },
    },
    store = maintenanceStore(base, {}),
    state = new CollectionStore(store, "u");
  assert.deepEqual(
    (await state.list("items")).sort((a, b) => a.id.localeCompare(b.id)),
    [
      { id: "a", version: 2 },
      { id: "b", version: 1 },
    ],
  );
  assert.equal(reads.length, 2);
  assert.ok(reads.every((k) => !k.endsWith("head.json")));
});
test("stores without a complete-listing guarantee retain head and next-version recovery", async () => {
  const prefix = "collection-v1/u/items/a/",
    values = new Map([
      [prefix + "head.json", { version: 1 }],
      [prefix + "0000000001.json", { id: "a", version: 1 }],
      [prefix + "0000000002.json", { id: "a", version: 2 }],
    ]);
  const state = new CollectionStore(
    { list: async () => [prefix + "head.json"], get: async (k) => values.get(k) ?? null },
    "u",
  );
  assert.deepEqual(await state.list("items"), [{ id: "a", version: 2 }]);
});
test("complete collection snapshots use one batched read and reject missing rows", async () => {
  let batches = 0;
  const prefix = "collection-v1/u/items/",
    keys = [
      prefix + "a/0000000001.json",
      prefix + "a/0000000002.json",
      prefix + "b/0000000001.json",
    ];
  let missing = false;
  const state = new CollectionStore(
    {
      completeListings: true,
      list: async () => keys,
      get: async () => {
        throw Error("NO_INDIVIDUAL_READ");
      },
      getMany: async (ks) => {
        batches++;
        assert.deepEqual(ks, [keys[1], keys[2]]);
        return missing
          ? [null, { id: "b", version: 1 }]
          : [
              { id: "a", version: 2 },
              { id: "b", version: 1 },
            ];
      },
    },
    "u",
  );
  assert.equal((await state.list("items")).length, 2);
  assert.equal(batches, 1);
  missing = true;
  await assert.rejects(state.list("items"), /DATABASE_RESPONSE_INVALID/);
});

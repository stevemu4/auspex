import assert from "node:assert/strict";
import test from "node:test";

import {
  BLOB_CAPACITY_BYTES,
  contentLengthBytes,
  formatStorageBytes,
  storageUsageState,
} from "../app/storage-usage.ts";

test("storage usage helpers parse metadata without downloading object bodies", () => {
  assert.equal(contentLengthBytes({ "content-length": "2048" }), 2048);
  assert.equal(contentLengthBytes({ "Content-Length": "4096" }), 4096);
  assert.equal(contentLengthBytes({ "content-length": "invalid" }), null);
  assert.equal(contentLengthBytes(undefined), null);
});

test("storage usage helpers format capacity and flag quota pressure", () => {
  assert.equal(BLOB_CAPACITY_BYTES, 1_000_000_000);
  assert.equal(formatStorageBytes(0), "0 B");
  assert.equal(formatStorageBytes(12_500), "12.5 KB");
  assert.equal(formatStorageBytes(2_500_000), "2.50 MB");
  assert.equal(storageUsageState(790_000_000, BLOB_CAPACITY_BYTES), "normal");
  assert.equal(storageUsageState(800_000_000, BLOB_CAPACITY_BYTES), "warning");
  assert.equal(storageUsageState(950_000_000, BLOB_CAPACITY_BYTES), "critical");
});

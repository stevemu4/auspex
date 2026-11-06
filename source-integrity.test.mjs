import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
test("generated operations files match the canonical source manifest", async () => {
  const root = import.meta.dirname;
  const manifest = JSON.parse(await fs.readFile(path.join(root, "SOURCE_MANIFEST.json"), "utf8"));
  for (const [name, expected] of Object.entries(manifest.files)) {
    assert.equal(
      createHash("sha256")
        .update(await fs.readFile(path.join(root, name)))
        .digest("hex"),
      expected,
      name,
    );
  }
});

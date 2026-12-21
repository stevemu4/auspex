import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("AR-07 compiled revision equals BUILD_ID, rejects malformed labels and archives old deployment command", async () => {
  const prior = process.env.AUSPEX_BUILD_REVISION;
  try {
    const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
    assert.ok(!scripts["deploy:edgeone"]);
    assert.ok(scripts["archive:deploy:edgeone"]);
    process.env.AUSPEX_BUILD_REVISION = "bad";
    await assert.rejects(import("../next.config.ts?invalid"), /INVALID_BUILD_REVISION/);
    process.env.AUSPEX_BUILD_REVISION = "abc123abc123-456789012345";
    const { default: config } = await import("../next.config.ts?valid");
    assert.equal(await config.generateBuildId(), config.env.AUSPEX_COMPILED_REVISION);
  } finally {
    if (prior === undefined) delete process.env.AUSPEX_BUILD_REVISION;
    else process.env.AUSPEX_BUILD_REVISION = prior;
  }
});

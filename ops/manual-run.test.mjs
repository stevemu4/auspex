import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
test("manual entrypoint distinguishes expected bounded stops from errors without external notifications", async () => {
  const dir = await mkdtemp(join(tmpdir(), "auspex-manual-"));
  try {
    await writeFile(
      join(dir, "manual-run.mjs"),
      await readFile(new URL("./manual-run.mjs", import.meta.url)),
    );
    await writeFile(
      join(dir, "runner.cjs"),
      "exports.createRunner=()=>async()=>JSON.parse(process.env.AUSPEX_TEST_RESULT);",
    );
    for (const [result, expected] of [
      [{ state: "incomplete", reason: "TIME_LIMIT", steps: 26 }, 0],
      [{ state: "incomplete", reason: "STEP_LIMIT", steps: 100 }, 0],
      [{ state: "budget_reached" }, 0],
      [{ state: "waiting", until: "2026-11-05T10:00:00Z" }, 0],
      [{ state: "cooldown", until: "2026-11-05T10:00:00Z" }, 0],
      [{ state: "waiting" }, 1],
      [{ state: "cooldown", until: "invalid" }, 1],
      [{ state: "partial" }, 1],
      [{ state: "incomplete", reason: "UNKNOWN" }, 1],
    ]) {
      const r = spawnSync(process.execPath, [join(dir, "manual-run.mjs")], {
        env: { ...process.env, AUSPEX_TEST_RESULT: JSON.stringify(result) },
        encoding: "utf8",
      });
      assert.equal(r.status, expected, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout), result);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

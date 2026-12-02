import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, stat, chmod, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  normalizeDeploymentPermissions,
  checkDeploymentPermissions,
} from "../scripts/deploy-permissions.mjs";

test("deployment files created under private umask become readable to the cloud worker", async () => {
  const dir = await mkdtemp(join(tmpdir(), "deploy-mode-test-"));
  try {
    const artifact = join(dir, ".edgeone");
    await mkdir(artifact, { mode: 0o700 });
    await writeFile(join(artifact, "index.mjs"), "export {};", { mode: 0o600 });
    await writeFile(join(artifact, "scf_bootstrap"), "#!/bin/sh\n", { mode: 0o700 });
    await writeFile(join(dir, ".env"), "PRIVATE=fixture", { mode: 0o600 });
    await assert.rejects(checkDeploymentPermissions(artifact), /NOT_ACCESSIBLE/);
    await normalizeDeploymentPermissions(artifact);
    await checkDeploymentPermissions(artifact);
    assert.equal((await stat(artifact)).mode & 0o777, 0o755);
    assert.equal((await stat(join(artifact, "index.mjs"))).mode & 0o777, 0o644);
    assert.equal((await stat(join(artifact, "scf_bootstrap"))).mode & 0o777, 0o755);
    assert.equal((await stat(join(dir, ".env"))).mode & 0o777, 0o600);
    await chmod(join(artifact, "index.mjs"), 0o600);
    await assert.rejects(checkDeploymentPermissions(artifact), /NOT_READABLE/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("deployment normalization cannot chmod a secret through an outside symlink", async () => {
  const dir = await mkdtemp(join(tmpdir(), "deploy-link-test-"));
  try {
    const artifact = join(dir, ".edgeone");
    await mkdir(artifact);
    await writeFile(join(dir, ".env"), "PRIVATE=fixture", { mode: 0o600 });
    await symlink(join(dir, ".env"), join(artifact, "outside"));
    await assert.rejects(normalizeDeploymentPermissions(artifact), /OUTSIDE_ARTIFACT/);
    assert.equal((await stat(join(dir, ".env"))).mode & 0o777, 0o600);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("host-only npm command shims are excluded without changing their targets", async () => {
  const dir = await mkdtemp(join(tmpdir(), "deploy-bin-test-"));
  try {
    const artifact = join(dir, ".edgeone");
    const bin = join(artifact, "node_modules", ".bin");
    await mkdir(bin, { recursive: true });
    await writeFile(join(dir, "tool.js"), "export {};", { mode: 0o600 });
    const link = join(bin, "tool");
    await symlink(join(dir, "tool.js"), link);
    await normalizeDeploymentPermissions(artifact);
    await assert.rejects(stat(link), { code: "ENOENT" });
    assert.equal((await stat(join(dir, "tool.js"))).mode & 0o777, 0o600);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

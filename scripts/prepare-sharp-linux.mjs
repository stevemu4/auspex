// Local macOS builds must carry Linux native dependencies into EdgeOne's SSR bundle.
// Versions and tarball integrity come from the existing lockfile; no upgrades or scripts run.
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const root = resolve(import.meta.dirname, "..");
const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
const packages = [
  "sharp-linux-x64",
  "sharp-libvips-linux-x64",
  "sharp-linux-arm64",
  "sharp-libvips-linux-arm64",
];
for (const name of packages) {
  const key = `node_modules/@img/${name}`,
    entry = lock.packages[key];
  if (
    !entry?.resolved?.startsWith("https://registry.npmjs.org/@img/") ||
    !entry.integrity?.startsWith("sha512-")
  )
    throw Error("Unpinned native dependency " + name);
  const cache = process.env.AUSPEX_NATIVE_TARBALLS;
  let bytes;
  if (cache) {
    bytes = await readFile(join(cache, name + "-" + entry.version + ".tgz"));
  } else {
    const response = await fetch(entry.resolved, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Error("Native dependency download failed " + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if ("sha512-" + createHash("sha512").update(bytes).digest("base64") !== entry.integrity)
    throw Error("Native dependency integrity mismatch " + name);
  const temp = await mkdtemp(join(tmpdir(), "auspex-sharp-"));
  try {
    const archive = join(temp, "package.tgz");
    await writeFile(archive, bytes);
    const listing = spawnSync("tar", ["-tzf", archive], { encoding: "utf8" });
    if (listing.status !== 0) throw Error("Cannot inspect native dependency");
    if (
      listing.stdout
        .trim()
        .split("\n")
        .some((p) => !p.startsWith("package/") || p.split("/").includes(".."))
    )
      throw Error("Invalid native dependency path");
    const destination = join(root, key);
    await mkdir(destination, { recursive: true });
    const extracted = spawnSync(
      "tar",
      ["-xzf", archive, "--strip-components=1", "-C", destination],
      { stdio: "inherit" },
    );
    if (extracted.status !== 0) throw Error("Cannot extract native dependency");
    const pkg = JSON.parse(await readFile(join(destination, "package.json"), "utf8"));
    if (pkg.version !== entry.version) throw Error("Native dependency version mismatch");
    console.log(`Prepared @img/${name}@${entry.version} (lockfile integrity verified)`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

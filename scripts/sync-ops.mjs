import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "ops");
const check = process.argv.includes("--check");
const manifestName = "SOURCE_MANIFEST.json";
const ignored = new Set([".git", "node_modules", manifestName]);
async function files(dir, base = dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    if (
      ignored.has(entry.name) ||
      entry.name.startsWith(".env") ||
      entry.name.includes(".private.")
    )
      continue;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...(await files(absolute, base)));
    else if (entry.isFile()) result.push(path.relative(base, absolute));
    else throw Error("Unsupported operations file: " + entry.name);
  }
  return result.sort();
}
const sql = await fs.readFile(path.join(root, "scripts/cloudbase-objects.sql"));
const copy = path.join(source, "cloudbase-objects.sql");
if (check) {
  if (!sql.equals(await fs.readFile(copy))) throw Error("SQL copy drifted; run npm run ops:sync");
} else await fs.writeFile(copy, sql);
const manifest = {
  schema: 1,
  canonical: "web-app/ops (SQL: web-app/scripts/cloudbase-objects.sql)",
  files: {},
};
for (const name of await files(source)) {
  manifest.files[name] = createHash("sha256")
    .update(await fs.readFile(path.join(source, name)))
    .digest("hex");
}
const serialized = JSON.stringify(manifest, null, 2) + "\n";
if (check) {
  if (serialized !== (await fs.readFile(path.join(source, manifestName), "utf8")))
    throw Error("Operations manifest drifted; run npm run ops:sync");
} else await fs.writeFile(path.join(source, manifestName), serialized);
const to = process.argv.indexOf("--to");
if (to !== -1) {
  if (check || !process.argv[to + 1]) throw Error("Use --to PATH without --check");
  const destination = path.resolve(process.argv[to + 1]);
  if (destination === source || root.startsWith(destination + path.sep))
    throw Error("Invalid destination");
  await fs.mkdir(destination, { recursive: true });
  const present = await fs.readdir(destination);
  if (present.length) {
    const metadata = JSON.parse(await fs.readFile(path.join(destination, "package.json"), "utf8"));
    if (metadata.name !== "auspex-private-operations")
      throw Error("Destination is not an AUSPEX operations checkout");
  }
  // Only prune files managed by a prior generated manifest, never local configuration.
  let previous;
  try {
    previous = JSON.parse(await fs.readFile(path.join(destination, manifestName), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const name of Object.keys(previous?.files || {})) {
    if (
      path.isAbsolute(name) ||
      name.split(path.sep).includes("..") ||
      name.startsWith(".env") ||
      name.includes(".private.")
    )
      throw Error("Invalid prior manifest");
    if (!(name in manifest.files)) await fs.rm(path.join(destination, name), { force: true });
  }
  for (const name of [...Object.keys(manifest.files), manifestName]) {
    await fs.mkdir(path.dirname(path.join(destination, name)), { recursive: true });
    await fs.copyFile(path.join(source, name), path.join(destination, name));
  }
}
console.log(
  check
    ? "Operations source and SQL copies match"
    : "Generated operations copies and checksum manifest",
);

import { atomicBlobStore } from "../shared/atomic-blob-store.ts";
// Dry-run by default. Never calls the model. Run with Node supporting TS stripping.
import { getStore } from "@edgeone/pages-blob";
import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { CloudbaseObjectStore, cloudbaseConfig } from "../lib/archive/cloudbase-store.ts";
import { backfillProviderCalls } from "../shared/provider-backfill.ts";
const args = process.argv.slice(2),
  value = (k) => {
    const i = args.indexOf(k);
    return i < 0 ? null : args[i + 1];
  };
const apply = args.includes("--apply"),
  cloud = args.includes("--cloud");
const sourceDir = value("--source-dir"),
  targetDir = value("--target-dir");
async function walk(base, prefix) {
  const out = [];
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    })) {
      const p = resolve(dir, entry.name);
      if (entry.isSymbolicLink()) throw Error("SYMLINK_NOT_ALLOWED");
      if (entry.isDirectory()) await visit(p);
      else out.push(p.slice(base.length + 1));
    }
  }
  await visit(resolve(base, prefix));
  return out;
}
function local(base) {
  base = resolve(base);
  const at = (k) => {
    const p = resolve(base, k);
    if (!p.startsWith(base + "/")) throw Error("INVALID_KEY");
    return p;
  };
  return {
    get: async (k) =>
      JSON.parse(
        await readFile(at(k), "utf8").catch((e) => {
          if (e.code === "ENOENT") return "null";
          throw e;
        }),
      ),
    list: async (p) => walk(base, p),
    setJSON: async (k, v) => {
      await mkdir(dirname(at(k)), { recursive: true, mode: 0o700 });
      await writeFile(at(k), JSON.stringify(v), { flag: "wx", mode: 0o600 });
    },
  };
}
let source, target;
if (cloud) {
  if (sourceDir || targetDir) throw Error("DO_NOT_MIX_LOCAL_AND_CLOUD");
  const config = cloudbaseConfig(process.env);
  if (!config || !process.env.EDGEONE_API_TOKEN || !process.env.EDGEONE_PROJECT_ID)
    throw Error("BACKFILL_CONFIG_REQUIRED");
  if (apply && value("--confirm-namespace") !== config.namespace)
    throw Error("EXPLICIT_NAMESPACE_CONFIRMATION_REQUIRED");
  source = new CloudbaseObjectStore(
    {
      get: async () => null,
      put: async () => {
        throw Error("READ_ONLY");
      },
      list: async () => [],
      binaryGet: async () => null,
      binaryPut: async () => {
        throw Error("READ_ONLY");
      },
    },
    config,
  );
  target = atomicBlobStore(
    process.env,
    getStore({
      name: "auspex-data",
      projectId: process.env.EDGEONE_PROJECT_ID,
      token: process.env.EDGEONE_API_TOKEN,
      consistency: "strong",
    }),
  );
} else {
  if (!sourceDir || !targetDir) throw Error("USE_SOURCE_DIR_AND_TARGET_DIR_OR_CLOUD");
  if (resolve(sourceDir) === resolve(targetDir)) throw Error("TARGET_MUST_DIFFER");
  source = local(sourceDir);
  const sink = local(targetDir);
  target = {
    get: sink.get,
    setJSON: sink.setJSON,
    list: async ({ prefix }) => ({ blobs: (await sink.list(prefix)).map((key) => ({ key })) }),
  };
}
const stats = await backfillProviderCalls(source, target, apply);
console.log(
  JSON.stringify(
    {
      mode: apply ? "apply" : "dry-run",
      ...stats,
      pricedMeanCny: stats.pricedCalls ? stats.maxNanoCny / 1e9 / stats.pricedCalls : null,
      unknownCallsExcludedFromMean: stats.unpricedCalls,
    },
    null,
    2,
  ),
);

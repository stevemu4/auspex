import type { ObjectStore } from "./repository.ts";
export function writesPaused(env: Record<string, string | undefined> = process.env) {
  const value = env.AUSPEX_ARCHIVE_MAINTENANCE || "";
  if (["", "0", "false"].includes(value)) return false;
  if (["1", "true"].includes(value)) return true;
  throw Error("MAINTENANCE_CONFIG_INVALID");
}
export function assertArchiveWritable(env: Record<string, string | undefined> = process.env) {
  if (writesPaused(env)) throw Error("ARCHIVE_MAINTENANCE");
}
/** Storage-level backstop also covers trusted workers that bypass HTTP routes. */
export function maintenanceStore(
  base: ObjectStore,
  env: Record<string, string | undefined> = process.env,
): ObjectStore {
  return {
    quotaSlot: base.quotaSlot
      ? async (...args) => {
          assertArchiveWritable(env);
          return base.quotaSlot!(...args);
        }
      : undefined,
    companyNamespace: base.companyNamespace,
    cacheNamespace: base.cacheNamespace,
    completeListings: base.completeListings,
    get: (k) => base.get(k),
    directoryRows: base.directoryRows ? (prefix) => base.directoryRows!(prefix) : undefined,
    getMany: base.getMany ? (keys) => base.getMany!(keys) : undefined,
    latest: base.latest ? (prefix) => base.latest!(prefix) : undefined,
    latestMany: base.latestMany ? (prefix) => base.latestMany!(prefix) : undefined,
    evidence: base.evidence ? (prefix, id) => base.evidence!(prefix, id) : undefined,
    list: (p) => base.list(p),
    binaryGet: (k) => base.binaryGet(k),
    put: async (k, v, onlyIfNew) => {
      assertArchiveWritable(env);
      await base.put(k, v, onlyIfNew);
    },
    binaryPut: async (k, v) => {
      assertArchiveWritable(env);
      await base.binaryPut(k, v);
    },
  };
}

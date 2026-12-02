import { digest, type ObjectStore } from "./repository.ts";
import { databaseKey } from "./cloudbase-store.ts";

/** Offline/frozen-source copy. No cutover, deletion, overwrites, binaries, or account migration. */
export async function copyArchiveObjects(source: ObjectStore, target: ObjectStore, apply = false) {
  const candidates = [
    ...(await source.list("archive-v1/")),
    ...(await source.list("collection-v1/")),
  ];
  const keys = [...new Set(candidates.filter((k) => k.endsWith(".json") && databaseKey(k)))].sort();
  const keySet = new Set(keys);
  const targetKeys = [
    ...(await target.list("archive-v1/")),
    ...(await target.list("collection-v1/")),
  ];
  if (targetKeys.some((k) => k.endsWith(".json") && databaseKey(k) && !keySet.has(k)))
    throw Error("MIGRATION_TARGET_EXTRA_KEYS");
  const manifest: { key: string; sha256: string; exists: boolean }[] = [];
  for (const key of keys) {
    const value = await source.get(key);
    if (value === null) throw Error("MIGRATION_SOURCE_MISSING");
    const sha256 = digest(JSON.stringify(value));
    const old = await target.get(key);
    if (old !== null && digest(JSON.stringify(old)) !== sha256)
      throw Error("MIGRATION_TARGET_CONFLICT");
    manifest.push({ key, sha256, exists: old !== null });
  }
  let copied = 0;
  if (apply) {
    for (const row of manifest) {
      const value = await source.get(row.key);
      if (value === null || digest(JSON.stringify(value)) !== row.sha256)
        throw Error("MIGRATION_SOURCE_CHANGED");
      if (!row.exists) {
        try {
          await target.put(row.key, value, true);
          copied++;
        } catch (error) {
          const back = await target.get(row.key);
          if (back === null || digest(JSON.stringify(back)) !== row.sha256) throw error;
        }
      }
    }
    for (const row of manifest) {
      if (digest(JSON.stringify(await target.get(row.key))) !== row.sha256)
        throw Error("MIGRATION_VERIFY_FAILED");
      if (digest(JSON.stringify(await source.get(row.key))) !== row.sha256)
        throw Error("MIGRATION_SOURCE_CHANGED");
    }
    const finalKeys = [
      ...(await source.list("archive-v1/")),
      ...(await source.list("collection-v1/")),
    ]
      .filter((k) => k.endsWith(".json") && databaseKey(k))
      .sort();
    if (JSON.stringify(finalKeys) !== JSON.stringify(keys)) throw Error("MIGRATION_SOURCE_CHANGED");
  }
  return {
    dryRun: !apply,
    total: keys.length,
    copied,
    alreadyPresent: manifest.filter((r) => r.exists).length,
    manifest,
  };
}

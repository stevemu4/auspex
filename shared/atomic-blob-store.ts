import {
  getStoredProviderUsage,
  type ProviderLedgerStore,
  type ProviderCallEvent,
} from "./provider-metering.ts";
import { getStore } from "@edgeone/pages-blob";
import { getStore as companyStore } from "./company-blob.ts";
import { CloudbaseObjectStore, cloudbaseConfig } from "../lib/archive/cloudbase-store.ts";

// EdgeOne Blob 0.0.18 explicitly does NOT enforce onlyIfNew. Critical
// coordination uses the existing PostgreSQL primary key, never a Blob mutex.
// Old Blob rows remain readable; there is no migration or reset of old quota.
const root = "collection-v1/_control/";
const coordinated = (key: string) =>
  /^(auth-control|plan-locks|plan-session-runs|plan-completions|usage-ledger|provider-call-intents|provider-usage-events|spend-settings-v1)\//.test(
    key,
  );
type BlobLike = {
  get(key: string, options?: { type: "json"; consistency: "strong" }): Promise<unknown>;
  list(options: { prefix?: string; consistency?: "strong" }): Promise<{ blobs: { key: string }[] }>;
  setJSON(key: string, value: unknown, options?: { onlyIfNew?: boolean }): Promise<unknown>;
};
type Database = {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown, onlyIfNew?: boolean): Promise<unknown>;
  list(prefix: string): Promise<string[]>;
  getMany?<T>(keys: string[]): Promise<(T | null)[]>;
  latest?<T>(prefix: string): Promise<T | null>;
  coordination?<T>(operation: string, key: string, data?: unknown): Promise<T>;
};
export function createAtomicStore<T extends BlobLike>(
  blob: T,
  database: Database,
): T & ProviderLedgerStore {
  const get = async (key: string, options?: { type: "json"; consistency: "strong" }) => {
    if (!coordinated(key)) return blob.get(key, options);
    const value = await database.get(root + key);
    return value ?? (await blob.get(key, { type: "json", consistency: "strong" }));
  };
  const list = async (options: { prefix?: string; consistency?: "strong" }) => {
    if (!options.prefix || !coordinated(options.prefix)) return blob.list(options);
    const [old, keys] = await Promise.all([
      blob.list({ ...options, consistency: "strong" }),
      database.list(root + options.prefix),
    ]);
    return {
      blobs: [
        ...new Set([...old.blobs.map((b) => b.key), ...keys.map((k) => k.slice(root.length))]),
      ]
        .sort()
        .map((key) => ({ key })),
    };
  };
  const getMany = async (keys: string[]) => {
    const coordinatedKeys = keys.filter(coordinated);
    const values = database.getMany
      ? await database.getMany(coordinatedKeys.map((k) => root + k))
      : await Promise.all(coordinatedKeys.map((k) => database.get(root + k)));
    const map = new Map(coordinatedKeys.map((k, i) => [k, values[i]]));
    return Promise.all(
      keys.map((k) => map.get(k) ?? get(k, { type: "json", consistency: "strong" })),
    );
  };
  const setJSON = async (key: string, value: unknown, options?: { onlyIfNew?: boolean }) => {
    if (!coordinated(key)) return blob.setJSON(key, value, options);
    if (
      options?.onlyIfNew &&
      (await blob.get(key, { type: "json", consistency: "strong" })) !== null
    ) {
      const e = new Error("PRECONDITION_FAILED") as Error & { code: string };
      e.code = "PRECONDITION_FAILED";
      throw e;
    }
    try {
      return await database.put(root + key, value, options?.onlyIfNew === true);
    } catch (error) {
      if (error instanceof Error && error.message === "PRECONDITION_FAILED") {
        Object.assign(error, { code: "PRECONDITION_FAILED" });
      }
      throw error;
    }
  };
  const latest = database.latest
    ? async <V>(prefix: string): Promise<V | null> => {
        if (coordinated(prefix)) {
          const value = await database.latest!<V>(root + prefix);
          // Security revisions were introduced in SQL; there is no legacy Blob namespace.
          if (value !== null || prefix.startsWith("auth-control/security/")) return value;
        }
        const keys = (await blob.list({ prefix, consistency: "strong" })).blobs
          .map((b) => b.key)
          .sort();
        return keys.length
          ? ((await blob.get(keys.at(-1)!, { type: "json", consistency: "strong" })) as V)
          : null;
      }
    : undefined;
  const spendState = async (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("INVALID_PROVIDER_CALL");
    const key = root + `provider-call-intents/${date}/`;
    let result = await database.coordination!<{ spentNanoCny: number; legacyReady: boolean }>(
      "spend_snapshot",
      key,
    );
    if (!result.legacyReady) {
      // Legacy Blob records are immutable. Exclude IDs already represented in
      // SQL so a copied final event or its intent can never be charged twice.
      const cloudKeys = (
        await Promise.all(
          ["provider-call-intents/", "provider-usage-events/"].map((prefix) =>
            database.list(root + prefix + date + "/"),
          ),
        )
      ).flat();
      const cloudIds = new Set(cloudKeys.map((value) => value.split("/").at(-1)));
      const legacy: ProviderLedgerStore = {
        get: (k, o) => blob.get(k, o),
        setJSON: async () => {
          throw Error("READ_ONLY");
        },
        list: async (o) => ({
          blobs: (await blob.list(o)).blobs.filter(
            (row) => !cloudIds.has(row.key.split("/").at(-1)),
          ),
        }),
      };
      const usage = await getStoredProviderUsage(date, legacy);
      result = await database.coordination!("spend_seed", key, {
        legacyNanoCny: (usage.deepseek.maxNanoCny || 0) + (usage.deepseek.unpricedNanoCny || 0),
      });
    }
    if (
      !result.legacyReady ||
      !Number.isSafeInteger(result.spentNanoCny) ||
      result.spentNanoCny < 0
    )
      throw Error("SPEND_LEDGER_UNAVAILABLE");
    return result.spentNanoCny;
  };
  const reserveProviderCall = async (
    key: string,
    event: ProviderCallEvent,
    reserveNanoCny: number,
    capNanoCny: number,
  ) => {
    const date = key.split("/")[1];
    await spendState(date);
    const [intent, final] = await Promise.all(
      [key, key.replace("provider-call-intents/", "provider-usage-events/")].map((k) =>
        blob.get(k, { type: "json", consistency: "strong" }),
      ),
    );
    if (intent || final) throw Error("PROVIDER_CALL_NOT_RESERVED");
    await database.coordination!("spend_reserve", root + key, {
      event,
      reserveNanoCny,
      capNanoCny,
    });
  };
  const acquireLock = async (prefix: string, ttlMs: number) => {
    const token = crypto.randomUUID();
    const { claimKey } = await database.coordination!<{ claimKey: string }>(
      "lock_acquire",
      root + prefix,
      { token, ttlMs },
    );
    if (typeof claimKey !== "string" || !claimKey.startsWith(root + prefix))
      throw Error("PLAN_LOCK_UNAVAILABLE");
    return async () => {
      await database.coordination!("lock_release", root + prefix, { token, claimKey });
    };
  };
  return new Proxy(blob, {
    get(target, name) {
      if (name === "get") return get;
      if (name === "getMany") return getMany;
      if (name === "list") return list;
      if (name === "setJSON") return setJSON;
      if (name === "latest") return latest;
      if (name === "spendTotal") return database.coordination ? spendState : undefined;
      if (name === "reserveProviderCall")
        return database.coordination ? reserveProviderCall : undefined;
      if (name === "acquireLock") return database.coordination ? acquireLock : undefined;
      if (name === "rateLimit")
        return database.coordination
          ? async (prefix: string, limit: number, expiresAt: number) => {
              await database.coordination!("rate_limit", root + prefix, { limit, expiresAt });
            }
          : undefined;
      const value = Reflect.get(target, name);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as T & ProviderLedgerStore;
}
export function atomicBlobStore(
  env: Record<string, string | undefined> = process.env,
  blob = env.AUSPEX_DATABASE_BACKEND === "company-postgres"
    ? companyStore("auspex-data")
    : getStore("auspex-data"),
) {
  const config = cloudbaseConfig(env);
  if (!config) throw Error("ATOMIC_DATABASE_REQUIRED");
  const unsupported = async () => {
    throw Error("ATOMIC_SCOPE_UNSUPPORTED");
  };
  const fallback = {
    get: async () => null,
    put: unsupported,
    list: async () => [],
    binaryGet: async () => null,
    binaryPut: unsupported,
  };
  return createAtomicStore(blob, new CloudbaseObjectStore(fallback, config));
}

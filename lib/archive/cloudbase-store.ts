import { companyQuota } from "./company-quota.ts";
import { companyDb } from "../../shared/company-postgres.ts";
import { counted } from "./telemetry.ts";
import { dnsFallbackFetch } from "../../shared/dns-fetch.ts";
import type { Evidence } from "./domain.ts";
import type { DirectoryRow, ObjectStore } from "./repository.ts";

export const databaseKey = (key: string) =>
  /^(archive-v1|collection-v1)\//.test(key) && !/^archive-v1\/[^/]+\/plans(?:\/|$)/.test(key);
export type CloudbaseConfig = {
  envId: string;
  apiKey: string;
  namespace: string;
  company?: boolean;
};
export function cloudbaseConfig(
  env: Record<string, string | undefined> = process.env,
): CloudbaseConfig | null {
  if (env.AUSPEX_DATABASE_BACKEND === "company-postgres") {
    return { company: true, envId: "company-stage", apiKey: "", namespace: "company_stage" };
  }
  if (!env.AUSPEX_DATABASE_BACKEND || env.AUSPEX_DATABASE_BACKEND === "blob") return null;
  if (env.AUSPEX_DATABASE_BACKEND !== "cloudbase") throw Error("DATABASE_BACKEND_INVALID");
  const envId = env.AUSPEX_CLOUDBASE_ENV_ID || "";
  const apiKey = env.AUSPEX_CLOUDBASE_API_KEY || "";
  const namespace = env.AUSPEX_CLOUDBASE_NAMESPACE || "";
  if (
    !/^[a-z0-9][a-z0-9-]{3,100}$/.test(envId) ||
    apiKey.length < 32 ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(namespace)
  ) {
    throw Error("DATABASE_CONFIG_INCOMPLETE");
  }
  return { envId, apiKey, namespace };
}

function databaseAuthFailure(status: number, operation: string, upstreamCode: unknown) {
  const code =
    typeof upstreamCode === "string" &&
    ["AUTH_DENIED", "AUTH_TEMPORARY", "PGRST301", "PGRST302"].includes(upstreamCode)
      ? upstreamCode
      : "UNKNOWN";
  // Safe diagnostics only: never log keys, URLs, request bodies or upstream messages.
  console.warn(JSON.stringify({ component: "cloudbase", operation, status, code }));
  return new Error("DATABASE_AUTH_FAILED", { cause: { status, operation, code } });
}

// Bound outbound RPC pressure across repository instances in one server worker.
// A full archive otherwise opens hundreds of simultaneous gateway requests.
let activeRpc = 0;
const rpcWaiters: Array<() => void> = [];
async function acquireRpc() {
  if (activeRpc < 8) {
    activeRpc++;
    return;
  }
  await new Promise<void>((resolve) => rpcWaiters.push(resolve));
}
function releaseRpc() {
  const next = rpcWaiters.shift();
  if (next) next();
  else activeRpc--;
}

/** Archive/task JSON and v2 private snapshots use SQL; images, accounts and legacy snapshots remain Blob-backed. */
export class CloudbaseObjectStore implements ObjectStore {
  get companyNamespace() {
    return this.config.company ? this.config.namespace : undefined;
  }
  get quotaSlot() {
    return this.config.company ? companyQuota.bind(null, this.config.namespace) : undefined;
  }
  readonly cacheNamespace: string;
  readonly completeListings = true;
  private readonly endpoint: string;
  private readonly fallback: ObjectStore;
  private readonly config: CloudbaseConfig;
  private readonly connection: typeof companyDb;
  private readonly transport: typeof fetch;
  constructor(
    fallback: ObjectStore,
    config: CloudbaseConfig,
    transport: typeof fetch = dnsFallbackFetch(),
    connection: typeof companyDb = companyDb,
  ) {
    this.connection = connection;
    this.fallback = fallback;
    this.config = config;
    this.transport = transport;
    this.endpoint = `https://${config.envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/auspex_objects_v1`;
    this.cacheNamespace = `cloudbase:${config.envId}:${config.namespace}:${fallback.cacheNamespace || "binary"}`;
  }
  private async rpc(
    operation: string,
    key: string,
    payload: string | null = null,
    onlyIfNew = false,
    after = "",
  ) {
    await acquireRpc();
    try {
      return await this.executeRpc(operation, key, payload, onlyIfNew, after);
    } finally {
      releaseRpc();
    }
  }
  private async executeRpc(
    operation: string,
    key: string,
    payload: string | null,
    onlyIfNew: boolean,
    after: string,
  ) {
    if (this.config.company) {
      try {
        const [row] = await counted("rpc", operation, key, () =>
          this.connection().unsafe("SELECT public.auspex_objects_v1($1,$2,$3,$4,$5,$6) AS result", [
            operation,
            this.config.namespace,
            key,
            payload,
            onlyIfNew,
            after,
          ]),
        );
        return row.result;
      } catch (error) {
        if ((error as { code?: string }).code === "23505") throw Error("PRECONDITION_FAILED");
        throw error;
      }
    }
    const attempts = [
      "get",
      "list",
      "heads",
      "directory",
      "latest",
      "evidence",
      "spend_snapshot",
    ].includes(operation)
      ? 2
      : 1;
    const response = await this.request("rpc", operation, key, attempts, () =>
      this.transport(this.endpoint, {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_operation: operation,
          p_namespace: this.config.namespace,
          p_key: key,
          p_payload: payload,
          p_only_if_new: onlyIfNew,
          p_after: after,
        }),
        signal: AbortSignal.timeout(20000),
      }),
    );
    if (!response.ok) {
      const error = (await response.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
      };
      if (error.code === "DATABASE_RESOURCE_ISOLATED") throw Error("DATABASE_RESOURCE_ISOLATED");
      if (
        operation === "directory" &&
        response.status === 400 &&
        ["22023", "DATABASE_22023"].includes(error.code ?? "") &&
        error.message === "INVALID_STORE_OPERATION"
      )
        throw Error("DIRECTORY_UNSUPPORTED");
      if (error.code === "23505" || error.code === "DATABASE_23505")
        throw Error("PRECONDITION_FAILED");
      if (response.status === 401 || response.status === 403)
        throw databaseAuthFailure(response.status, operation, error.code);
      throw Error(`DATABASE_REQUEST_FAILED_${response.status}`);
    }
    return response.json();
  }
  private async request(
    kind: "rpc" | "rest",
    op: string,
    key: string,
    attempts: number,
    send: () => Promise<Response>,
  ) {
    for (let i = 0; i < attempts; i++) {
      let response: Response | undefined;
      try {
        response = await counted(kind, op, key, send, i > 0);
      } catch (cause) {
        if (i + 1 === attempts) throw new Error("DATABASE_UNAVAILABLE", { cause });
      }
      if (response) {
        if (![429, 502, 503, 504].includes(response.status) || i + 1 === attempts) return response;
        const error = await response
          .clone()
          .json()
          .catch(() => ({}));
        if (error.code === "DATABASE_RESOURCE_ISOLATED") return response;
        await response.body?.cancel().catch(() => {});
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw Error("DATABASE_UNAVAILABLE");
  }
  async get<T>(key: string): Promise<T | null> {
    if (!databaseKey(key)) return this.fallback.get<T>(key);
    const result = (await this.rpc("get", key)) as { payload: string | null };
    if (!result || (result.payload !== null && typeof result.payload !== "string"))
      throw Error("DATABASE_RESPONSE_INVALID");
    return result.payload === null ? null : (JSON.parse(result.payload) as T);
  }
  private async tableRows<T>(url: URL, operation: string, key: string): Promise<T[]> {
    await acquireRpc();
    try {
      if (this.config.company) {
        const db = this.connection();
        if (operation === "getMany") {
          const keys = url.searchParams.get("object_key")!.slice(4, -1).split(",");
          return (await counted("rpc", operation, key, () =>
            db.unsafe(
              "SELECT object_key,payload FROM public.auspex_objects WHERE namespace=$1 AND object_key=ANY($2::text[])",
              [this.config.namespace, db.array(keys)],
            ),
          )) as unknown as T[];
        }
        if (operation === "directory") {
          const cursor = url.searchParams
            .getAll("object_key")
            .find((part) => part.startsWith("gt."))!
            .slice(3);
          return (await counted("rpc", operation, key, () =>
            db.unsafe(
              `SELECT object_key,payload->>'brandId' AS "brandId",payload->>'brandName' AS "brandName"
            FROM public.auspex_objects WHERE namespace=$1 AND starts_with(object_key,$2) AND object_key COLLATE "C">$3
            ORDER BY object_key COLLATE "C" LIMIT 500`,
              [this.config.namespace, key, cursor],
            ),
          )) as unknown as T[];
        }
        throw Error("UNSUPPORTED_COMPANY_QUERY");
      }
      const response = await this.request("rest", operation, key, 2, () =>
        this.transport(url.toString(), {
          cache: "no-store",
          redirect: "error",
          headers: { Authorization: `Bearer ${this.config.apiKey}` },
          signal: AbortSignal.timeout(20000),
        }),
      );
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        if (error.code === "DATABASE_RESOURCE_ISOLATED") throw Error("DATABASE_RESOURCE_ISOLATED");
        if ([401, 403].includes(response.status))
          throw databaseAuthFailure(response.status, operation, error.code);
        throw Error(`DATABASE_REQUEST_FAILED_${response.status}`);
      }
      const rows = await response.json();
      if (!Array.isArray(rows)) throw Error("DATABASE_RESPONSE_INVALID");
      return rows;
    } finally {
      releaseRpc();
    }
  }
  async directoryRows(prefix: string): Promise<DirectoryRow[]> {
    if (!/^archive-v1\/[a-zA-Z0-9_-]+\/index\/$/.test(prefix)) throw Error("INVALID_KEY");
    const rows: DirectoryRow[] = [];
    let after = prefix;
    try {
      for (;;) {
        const result = (await this.rpc("directory", prefix, null, false, after)) as {
          rows: { head: string; key: string; brandId: string; brandName: string }[];
        };
        if (!Array.isArray(result?.rows) || result.rows.length > 500)
          throw Error("DATABASE_RESPONSE_INVALID");
        for (const row of result.rows) {
          if (
            !row ||
            typeof row.head !== "string" ||
            row.head <= after ||
            !row.head.startsWith(prefix) ||
            typeof row.key !== "string" ||
            !row.key.startsWith(row.head) ||
            typeof row.brandName !== "string" ||
            typeof row.brandId !== "string"
          )
            throw Error("DATABASE_RESPONSE_INVALID");
          const id = row.head.slice(prefix.length, -1);
          if (
            !row.head.endsWith("/") ||
            !/^[a-zA-Z0-9_-]+$/.test(id) ||
            !/^\d+\.json$/.test(row.key.slice(row.head.length))
          )
            throw Error("DATABASE_RESPONSE_INVALID");
          rows.push({ id, key: row.key, brandId: row.brandId, brandName: row.brandName });
          after = row.head;
        }
        // Both full-page sizes can signal another page during a rolling upgrade.
        if (result.rows.length !== 200 && result.rows.length !== 500) return rows;
      }
    } catch (error) {
      if (rows.length || !(error instanceof Error) || error.message !== "DIRECTORY_UNSUPPORTED")
        throw error;
    }
    return this.legacyDirectoryRows(prefix);
  }
  async legacyDirectoryRows(prefix: string): Promise<DirectoryRow[]> {
    if (!/^archive-v1\/[a-zA-Z0-9_-]+\/index\/$/.test(prefix)) throw Error("INVALID_KEY");
    const heads = new Map<string, { version: number; row: DirectoryRow }>();
    let cursor = prefix;
    for (;;) {
      const url = new URL(this.endpoint.replace("/rpc/auspex_objects_v1", "/auspex_objects"));
      url.searchParams.set(
        "select",
        "object_key,brandId:payload->>brandId,brandName:payload->>brandName",
      );
      url.searchParams.set("namespace", "eq." + this.config.namespace);
      url.searchParams.set("object_key", "like." + prefix.replaceAll("_", "\\_") + "*");
      url.searchParams.append("object_key", "gt." + cursor);
      url.searchParams.set("order", "object_key.asc");
      url.searchParams.set("limit", "500");
      const rows = await this.tableRows<{ object_key: string; brandId: string; brandName: string }>(
        url,
        "directory",
        prefix,
      );
      for (const { object_key: key, brandId, brandName } of rows) {
        if (typeof key !== "string" || !key.startsWith(prefix) || key === cursor)
          throw Error("DATABASE_RESPONSE_INVALID");
        cursor = key;
        const match = /^([a-zA-Z0-9_-]+)\/(\d+)\.json$/.exec(key.slice(prefix.length));
        if (!match) continue;
        if (typeof brandId !== "string" || typeof brandName !== "string")
          throw Error("DATABASE_RESPONSE_INVALID");
        const [, id, raw] = match,
          version = Number(raw);
        if (!heads.has(id) || heads.get(id)!.version < version)
          heads.set(id, { version, row: { id, key, brandId, brandName } });
      }
      // Gateways may cap a page below the requested limit.
      if (!rows.length) break;
    }
    return [...heads.values()].map((entry) => entry.row);
  }
  /** Batched immutable object reads. No cache, schema change or new privileges.
   * The existing service-role table policy and explicit namespace remain active.
   * Missing rows use the RPC path to protect against gateway row truncation. */
  async getMany<T>(keys: string[]): Promise<(T | null)[]> {
    const output = new Map<string, T | null>();
    const cloud = [...new Set(keys)].filter(databaseKey);
    if (cloud.some((key) => !/^[-a-zA-Z0-9_./]+$/.test(key))) throw Error("INVALID_KEY");
    await Promise.all(
      [...new Set(keys)]
        .filter((key) => !databaseKey(key))
        .map(async (key) => {
          output.set(key, await this.fallback.get<T>(key));
        }),
    );
    const chunks = Array.from({ length: Math.ceil(cloud.length / 40) }, (_, i) =>
      cloud.slice(i * 40, (i + 1) * 40),
    );
    await Promise.all(
      chunks.map(async (chunk) => {
        const url = new URL(this.endpoint.replace("/rpc/auspex_objects_v1", "/auspex_objects"));
        url.search = new URLSearchParams({
          select: "object_key,payload",
          namespace: "eq." + this.config.namespace,
          object_key: "in.(" + chunk.join(",") + ")",
          limit: String(chunk.length),
        }).toString();
        const rows = await this.tableRows<{ object_key: string; payload: T }>(
          url,
          "getMany",
          chunk[0],
        );
        if (
          !Array.isArray(rows) ||
          rows.some(
            (row) => !row || !chunk.includes(row.object_key) || !Object.hasOwn(row, "payload"),
          ) ||
          new Set(rows.map((row) => row.object_key)).size !== rows.length
        )
          throw Error("DATABASE_RESPONSE_INVALID");
        rows.forEach((row) => output.set(row.object_key, row.payload));
        // A direct company SQL query is complete. Only the REST gateway can truncate a page.
        if (this.config.company) return;
        await Promise.all(
          chunk
            .filter((key) => !output.has(key))
            .map(async (key) => output.set(key, await this.get<T>(key))),
        );
      }),
    );
    return keys.map((key) => output.get(key) ?? null);
  }
  async put(key: string, value: unknown, onlyIfNew = false) {
    if (!databaseKey(key)) return this.fallback.put(key, value, onlyIfNew);
    const payload = JSON.stringify(value);
    if (payload === undefined) throw Error("DATABASE_PAYLOAD_INVALID");
    await this.rpc("put", key, payload, onlyIfNew);
  }
  async list(prefix: string): Promise<string[]> {
    if (!databaseKey(prefix)) return this.fallback.list(prefix);
    const keys: string[] = [];
    let after = "";
    for (;;) {
      const result = (await this.rpc("list", prefix, null, false, after)) as { keys: string[] };
      if (
        !Array.isArray(result?.keys) ||
        result.keys.some(
          (key) => typeof key !== "string" || !key.startsWith(prefix) || key <= after,
        )
      )
        throw Error("DATABASE_RESPONSE_INVALID");
      if (new Set(result.keys).size !== result.keys.length)
        throw Error("DATABASE_RESPONSE_INVALID");
      keys.push(...result.keys);
      if (result.keys.length < 200) return keys;
      after = result.keys.at(-1)!;
    }
  }
  async latest<T>(prefix: string): Promise<T | null> {
    if (!databaseKey(prefix)) {
      const keys = (await this.fallback.list(prefix)).sort();
      return keys.length ? this.fallback.get<T>(keys.at(-1)!) : null;
    }
    const value = (await this.rpc("latest", prefix)) as { payload: string | null };
    if (!value || (value.payload !== null && typeof value.payload !== "string"))
      throw Error("DATABASE_RESPONSE_INVALID");
    return value.payload === null ? null : (JSON.parse(value.payload) as T);
  }
  async latestMany<T>(prefix: string): Promise<T[]> {
    const rows: T[] = [];
    let after = "";
    for (;;) {
      const result = (await this.rpc("heads", prefix, null, false, after)) as {
        rows: { key: string; value: T }[];
      };
      if (
        !Array.isArray(result?.rows) ||
        result.rows.some(
          (row) =>
            !row ||
            typeof row.key !== "string" ||
            !row.key.startsWith(prefix) ||
            row.key <= after ||
            !row.value,
        ) ||
        new Set(result.rows.map((row) => row.key)).size !== result.rows.length
      )
        throw Error("DATABASE_RESPONSE_INVALID");
      rows.push(...result.rows.map((row) => row.value));
      if (result.rows.length < 200) return rows;
      after = result.rows.at(-1)!.key;
    }
  }
  async evidence(
    prefix: string,
    evidenceId: string,
  ): Promise<{ version: number; evidence: Evidence } | null> {
    const result = (await this.rpc("evidence", prefix, JSON.stringify({ evidenceId }))) as {
      payload: string | null;
    };
    if (!result || (result.payload !== null && typeof result.payload !== "string"))
      throw Error("DATABASE_RESPONSE_INVALID");
    const value = result.payload === null ? null : JSON.parse(result.payload);
    if (value && (!Number.isSafeInteger(value.version) || value.evidence?.id !== evidenceId))
      throw Error("DATABASE_RESPONSE_INVALID");
    return value;
  }
  async coordination<T>(operation: string, key: string, data?: unknown): Promise<T> {
    const result = (await this.rpc(
      operation,
      key,
      data === undefined ? null : JSON.stringify(data),
    )) as T & { error?: string };
    if (result?.error) {
      if (
        [
          "PLAN_BUSY",
          "AUTH_RATE_LIMIT",
          "GLOBAL_SPEND_CAP",
          "SPEND_LEDGER_UNAVAILABLE",
          "PROVIDER_CALL_NOT_RESERVED",
        ].includes(result.error)
      )
        throw Error(result.error);
      throw Error("DATABASE_RESPONSE_INVALID");
    }
    return result;
  }
  binaryGet(key: string) {
    return this.fallback.binaryGet(key);
  }
  binaryPut(key: string, value: ArrayBuffer) {
    return this.fallback.binaryPut(key, value);
  }
}

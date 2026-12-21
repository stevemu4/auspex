import { AsyncLocalStorage } from "node:async_hooks";
const routes = new Set([
  "cabinet-layout",
  "brand-cases",
  "brand-prefetch",
  "archive-read",
  "archive-write",
  "diagnostics",
  "manual-queue",
  "manual-update",
  "health-deep",
  "health-ping",
]);
type Kind = "rpc" | "rest" | "blob";
const empty = () => ({ calls: 0, rows: 0, retries: 0, errors: 0, ms: 0 });
type Counts = ReturnType<typeof empty>;
function frame(route: string) {
  return {
    component: "telemetry",
    route: routes.has(route) ? route : "other",
    total_ms: 0,
    calls: 0,
    rpc: 0,
    rest: 0,
    blob: 0,
    auth_ms: 0,
    db_ms: 0,
    blob_ms: 0,
    byOp: {} as Record<string, Counts>,
  };
}
const storage = new AsyncLocalStorage<ReturnType<typeof frame>>();
let totals: Record<string, Counts> = {};
const recent: ReturnType<typeof frame>[] = [];
let last = Date.now();
export function storeTelemetrySnapshot() {
  return { operations: { ...totals }, recent: [...recent] };
}
export function resetStoreTelemetry() {
  totals = {};
  recent.length = 0;
  last = Date.now();
}
const keyCategories: Record<string, string> = {
  "archive-thumbnails-v2": "media",
  history: "plans",
  "plan-jobs": "plans",
  "plan-locks": "plans",
  "operations-v1": "operations",
  "ops-v1": "operations",
  "archive-access-v1": "sharing",
  usage: "model-quota",
  "provider-usage-events": "model-quota",
  "provider-call-intents": "model-quota",
  "spend-settings-v1": "model-quota",
  "usage-ledger": "model-quota",
  "plan-completions": "plans",
  "plan-session-runs": "plans",
  "auth-control": "session",
  accounts: "session",
  users: "session",
  sessions: "session",
};
export function category(key: string) {
  const [root, scope, area] = key.split("/", 3);
  if (root === "archive-preferences-v2" || key.endsWith("/preferences.json")) return "prefs";
  if (root === "collection-v1") {
    if (scope === "_account-profiles") return "profile";
    if (scope === "_control" && area === "sharing") return "sharing";
    if (key.includes("/manual-xhs/")) return "queue";
    if (scope === "_control" && Object.hasOwn(keyCategories, area)) return keyCategories[area];
    if (scope === "_control") return "collection-control";
    if (area === "items") return "collection-items";
    if (area === "runs") return "collection-runs";
    if (area === "settings") return "collection-settings";
    return "collection";
  }
  if (root === "archive-v1") {
    if (["index", "brands", "cases", "jobs"].includes(area)) return area;
    if (["images", "evidence", "assets"].includes(area)) return "media";
    if (["plans", "private-plans-v2"].includes(area)) return "plans";
    if (area === "receipts" || area === "dedup") return "archive-writes";
    return "archive";
  }
  return Object.hasOwn(keyCategories, root) ? keyCategories[root] : "other";
}
const known = new Set([
  "get",
  "put",
  "list",
  "heads",
  "latest",
  "directory",
  "evidence",
  "quotaReserve",
  "quotaRefund",
  "collectionHeads",
  "collectionMetadata",
  "collectionPage",
  "collectorCandidates",
  "getMany",
  "binaryGet",
  "binaryPut",
  "spend_snapshot",
]);
export async function counted<T>(
  kind: Kind,
  operation: string,
  key: string,
  fn: () => Promise<T>,
  retry = false,
) {
  const started = performance.now();
  let failed = false,
    rows = 0;
  try {
    const value = await fn();
    rows = Array.isArray(value) ? value.length : 0;
    failed = value instanceof Response && !value.ok;
    return value;
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    const ms = Math.round(performance.now() - started);
    const op = kind + "." + category(key) + "." + (known.has(operation) ? operation : "other");
    const add = (map: Record<string, Counts>) => {
      const c = (map[op] ??= empty());
      c.calls++;
      c.rows += rows;
      c.ms += ms;
      c.retries += Number(retry);
      c.errors += Number(failed);
    };
    add(totals);
    const current = storage.getStore();
    if (current) {
      current.calls++;
      current[kind]++;
      current[kind === "blob" ? "blob_ms" : "db_ms"] += ms;
      add(current.byOp);
    }
    const interval = Math.max(30000, Number(process.env.AUSPEX_TELEMETRY_LOG_INTERVAL_MS) || 60000);
    if (Date.now() - last >= interval) {
      last = Date.now();
      console.info(JSON.stringify({ component: "store-metrics", operations: totals }));
    }
  }
}
export async function authTiming<T>(fn: () => Promise<T>) {
  const current = storage.getStore();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    if (current) current.auth_ms += Math.round(performance.now() - start);
  }
}
export function traced<T>(route: string, fn: () => Promise<T>) {
  const current = frame(route);
  const start = performance.now();
  return storage.run(current, async () => {
    try {
      const result = await fn();
      if (result instanceof Response)
        result.headers.set(
          "Server-Timing",
          `auth;dur=${current.auth_ms}, db;dur=${current.db_ms}, blob;dur=${current.blob_ms}`,
        );
      return result;
    } finally {
      current.total_ms = Math.round(performance.now() - start);
      recent.push(current);
      if (recent.length > 32) recent.shift();
      console.info(JSON.stringify(current));
    }
  });
}

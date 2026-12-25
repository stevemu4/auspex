import { atomicBlobStore } from "./atomic-blob-store.ts";
import {
  getStoredProviderUsage,
  shanghaiUsageDate,
  type ProviderLedgerStore,
} from "./provider-metering.ts";
import { MODEL_PRICES, canonicalModel } from "./model-pricing.ts";
const root = "spend-settings-v1/";
export const spendEnabled = (env: Record<string, string | undefined> = process.env) =>
  env.AUSPEX_SPEND_GATE_ENABLED !== "false";

/** Share of the global daily cap usable by background collection (default 75%, leaving 25% headroom for interactive researchers). */
export function collectionBudgetShare(env: Record<string, string | undefined> = process.env) {
  const raw = Number(env.AUSPEX_COLLECTION_BUDGET_SHARE);
  if (!Number.isFinite(raw)) return 0.75;
  return Math.min(Math.max(raw, 0.1), 1);
}
type SpendCode = "GLOBAL_SPEND_CAP" | "SPEND_LEDGER_UNAVAILABLE" | "DEEPSEEK_BALANCE_EXHAUSTED";
export class SpendBlocked extends Error {
  code: SpendCode;
  constructor(code: SpendCode) {
    super(code);
    this.code = code;
  }
}
export async function readSpendSettings(store: ProviderLedgerStore = atomicBlobStore()) {
  type Settings = { version: number; dailySpendCapCny: number };
  let value: Settings | null;
  if (store.latest) value = await store.latest<Settings>(root);
  else {
    const { blobs } = await store.list({ prefix: root, consistency: "strong" });
    const keys = blobs
      .map((b) => b.key)
      .filter((k) => /^spend-settings-v1\/\d{10}\.json$/.test(k))
      .sort();
    value = keys.length
      ? ((await store.get(keys.at(-1)!, { type: "json", consistency: "strong" })) as Settings)
      : null;
    if (keys.length && !value) throw Error("SPEND_SETTINGS_INVALID");
  }
  if (!value) return { version: 0, dailySpendCapCny: 20 };
  if (
    !value ||
    !Number.isFinite(value.dailySpendCapCny) ||
    value.dailySpendCapCny < 1 ||
    value.dailySpendCapCny > 50
  )
    throw Error("SPEND_SETTINGS_INVALID");
  return value;
}
export async function saveSpendSettings(
  cap: number,
  expectedVersion: number,
  store: ProviderLedgerStore = atomicBlobStore(),
) {
  if (!Number.isFinite(cap) || cap < 1 || cap > 50) throw Error("INVALID_FIELDS");
  const current = await readSpendSettings(store);
  if (current.version !== expectedVersion) throw Error("VERSION_CONFLICT");
  const value = { version: current.version + 1, dailySpendCapCny: cap };
  try {
    await store.setJSON(root + String(value.version).padStart(10, "0") + ".json", value, {
      onlyIfNew: true,
    });
  } catch (e) {
    if ((await readSpendSettings(store)).version > expectedVersion) throw Error("VERSION_CONFLICT");
    throw e;
  }
  return value;
}
export async function spendSnapshot(
  store: ProviderLedgerStore = atomicBlobStore(),
  now = Date.now(),
) {
  const [settings, usage] = await Promise.all([
    readSpendSettings(store),
    getStoredProviderUsage(shanghaiUsageDate(now), store),
  ]);
  return {
    date: shanghaiUsageDate(now),
    ...settings,
    spentNanoCny: (usage.deepseek.maxNanoCny || 0) + (usage.deepseek.unpricedNanoCny || 0),
    pricedRequests: usage.deepseek.costedRequests || 0,
    unpricedRequests: usage.deepseek.requests - (usage.deepseek.costedRequests || 0),
    unpricedNanoCny: usage.deepseek.unpricedNanoCny || 0,
  };
}
export function worstCallNanoCny(endpoint: string, model: string, body: unknown) {
  if (["/v1/tools/search", "/v1/tools/fetch"].includes(endpoint)) return 5_000_000;
  const price = MODEL_PRICES[canonicalModel(model)];
  if (!price) throw new SpendBlocked("SPEND_LEDGER_UNAVAILABLE");
  let data: Record<string, unknown>;
  try {
    data = typeof body === "string" ? JSON.parse(body) : (body as Record<string, unknown>);
  } catch {
    throw new SpendBlocked("SPEND_LEDGER_UNAVAILABLE");
  }
  if (!data || !Number.isFinite(Number(data.max_tokens)) || Number(data.max_tokens) <= 0)
    throw new SpendBlocked("SPEND_LEDGER_UNAVAILABLE");
  const serialized = JSON.stringify(data.messages || []);
  // UTF-8 byte count is conservative for text; image input is reserved at the
  // model's full 1M context because a URL's string length does not bound pixels.
  const input = serialized.includes("image_url")
    ? 1_000_000
    : new TextEncoder().encode(serialized).length + 1024;
  return Math.ceil((input * price.miss + Number(data.max_tokens) * price.output) * 1000);
}
export async function requireSpendRoom(
  reserveNanoCny: number,
  store: ProviderLedgerStore = atomicBlobStore(),
  now = Date.now(),
  capOverride?: number,
  share = 1,
) {
  let snapshot;
  try {
    if (store.spendTotal) {
      const [settings, spentNanoCny] = await Promise.all([
        readSpendSettings(store),
        store.spendTotal(shanghaiUsageDate(now)),
      ]);
      snapshot = { date: shanghaiUsageDate(now), ...settings, spentNanoCny };
    } else snapshot = await spendSnapshot(store, now);
  } catch {
    throw new SpendBlocked("SPEND_LEDGER_UNAVAILABLE");
  }
  const cap = Math.floor(
    Math.min(capOverride ?? snapshot.dailySpendCapCny, snapshot.dailySpendCapCny) * 1e9 * share,
  );
  if (snapshot.spentNanoCny >= cap || snapshot.spentNanoCny + reserveNanoCny > cap)
    throw new SpendBlocked("GLOBAL_SPEND_CAP");
  let balance;
  try {
    balance = (await store.get("operations-v1/balance.json", {
      type: "json",
      consistency: "strong",
    })) as { available?: boolean; at?: string } | null;
  } catch {
    /* A missing balance snapshot is unknown, not exhausted. */
  }
  if (balance?.available === false && Date.parse(balance.at || "") > now - 600000)
    throw new SpendBlocked("DEEPSEEK_BALANCE_EXHAUSTED");
  return snapshot;
}

export async function gateAccountCharge<T>(
  charge: () => Promise<T>,
  store?: ProviderLedgerStore,
  now = Date.now(),
) {
  if (spendEnabled()) await requireSpendRoom(1, store, now);
  return charge();
}

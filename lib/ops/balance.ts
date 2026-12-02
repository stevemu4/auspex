import type { ObjectStore } from "../archive/repository.ts";
export type Balance = { at: string; state: "ok" | "low" | "unavailable"; available?: boolean };
const day = (n: number) => new Date(n + 28800000).toISOString().slice(0, 10);
/** Cache healthy balance per Beijing date; retry low/unknown balance after ten minutes. */
export async function readBalance(
  store: ObjectStore,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<Balance> {
  const key = "operations-v1/balance.json",
    old = await store.get<Balance>(key),
    at = new Date(now).toISOString();
  const previous = Date.parse(old?.at || "");
  if (
    old &&
    Number.isFinite(previous) &&
    previous <= now &&
    day(previous) === day(now) &&
    (old.state === "ok" || now - previous < 600000)
  )
    return old;
  let result: Balance = { at, state: "unavailable" };
  try {
    if (!env.RBB_KEY) return result;
    const r = await fetchImpl("https://api.deepseek.com/user/balance", {
      headers: { Authorization: "Bearer " + env.RBB_KEY },
      signal: AbortSignal.timeout(12000),
      redirect: "error",
      cache: "no-store",
    });
    if (r.status === 402) result = { at, state: "low", available: false };
    if (!r.ok) {
      await store.put(key, result);
      return result;
    }
    const j = (await r.json()) as {
      is_available: boolean;
      balance_infos: { currency: string; total_balance: string }[];
    };
    if (typeof j.is_available !== "boolean" || !Array.isArray(j.balance_infos)) return result;
    const cny = j.balance_infos.find((v) => v.currency === "CNY"),
      amount = Number(cny?.total_balance);
    result = {
      at,
      state:
        !j.is_available || (cny && Number.isFinite(amount) && amount < 10)
          ? "low"
          : cny && Number.isFinite(amount)
            ? "ok"
            : "unavailable",
      available: j.is_available,
    };
  } catch {
    /* Explicit unknown; never fabricate an available balance. */
  }
  await store.put(key, result);
  return result;
}
export function balanceBlock(balance: Balance) {
  return balance.available === false ? "DEEPSEEK_BALANCE_EXHAUSTED" : null;
}

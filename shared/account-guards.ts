import { isIP } from "node:net";
import type { ProviderLedgerStore } from "./provider-metering.ts";
import { lockPlanJob } from "./plan-execution.ts";
const read = { type: "json", consistency: "strong" } as const;
export const HISTORY_MAX_BYTES = 5_000_000;
export function jsonBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}
export function assertHistorySize(entries: unknown) {
  if (jsonBytes(entries) > HISTORY_MAX_BYTES) throw Error("HISTORY_CAP");
}
export function mergeHistoryEntries<T extends { id: string; createdAt: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  const merged = new Map(existing.map((e) => [e.id, e]));
  for (const e of incoming) merged.set(e.id, e);
  const retained = [...merged.values()].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  assertHistorySize(retained);
  return retained;
}
export async function accountDigest(value: string) {
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
export function clientIp(request: Request) {
  // EdgeOne overwrites this header at its trusted ingress. Do not trust the
  // client-supplied first X-Forwarded-For hop. Verify overwrite in hosted preview.
  const ip = request.headers.get("eo-connecting-ip")?.trim() || "";
  if (!isIP(ip)) throw Error("AUTH_IP_UNAVAILABLE");
  // Canonicalize IPv6 text so alternate spellings do not create new buckets.
  return isIP(ip) === 6 ? new URL(`http://[${ip}]/`).hostname.slice(1, -1) : ip;
}
export async function authRateLimit(
  store: ProviderLedgerStore,
  request: Request,
  action: "login" | "register",
  now = Date.now(),
) {
  const ip = clientIp(request),
    windowMs = 15 * 60_000,
    window = Math.floor(now / windowMs),
    limit = action === "login" ? 30 : 5;
  const digest = await accountDigest(ip),
    prefix = `auth-control/rate/${action}/${window}/${digest}/`;
  if (store.rateLimit) return store.rateLimit(prefix, limit, (window + 1) * windowMs);
  for (let slot = 0; slot < limit; slot++) {
    try {
      await store.setJSON(`${prefix}${slot}.json`, { at: now }, { onlyIfNew: true });
      return;
    } catch (e) {
      if (!(e instanceof Error && e.message === "PRECONDITION_FAILED")) throw e;
    }
  }
  throw Error("AUTH_RATE_LIMIT");
}
type Invite = { id: string; emailHash: string; createdAt: string; expiresAt: string };
export async function issueInvite(
  store: ProviderLedgerStore,
  email: string,
  days = 7,
  now = Date.now(),
) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw Error("INVITE_INVALID");
  const code = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url"),
    id = await accountDigest(code);
  const invite: Invite = {
    id,
    emailHash: await accountDigest(email),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + days * 86400_000).toISOString(),
  };
  await store.setJSON(`auth-control/invites/${id}.json`, invite, { onlyIfNew: true });
  return { code, id, expiresAt: invite.expiresAt };
}
export async function withInvite<T>(
  store: ProviderLedgerStore,
  code: string,
  email: string,
  create: () => Promise<T>,
  now = Date.now(),
) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) throw Error("INVITE_INVALID");
  const id = await accountDigest(code),
    release = await lockPlanJob(store, "account-invites", id);
  try {
    const invite = (await store.get(`auth-control/invites/${id}.json`, read)) as Invite | null;
    if (
      !invite ||
      invite.emailHash !== (await accountDigest(email)) ||
      Date.parse(invite.expiresAt) <= now ||
      (await store.get(`auth-control/revoked/${id}.json`, read)) ||
      (await store.get(`auth-control/used/${id}.json`, read))
    )
      throw Error("INVITE_INVALID");
    // Reserve before creating the account. An ambiguous failure must never make
    // the invite reusable; pending reservations are consumed until an admin reissues.
    await store.setJSON(
      `auth-control/used/${id}.json`,
      { at: now, status: "pending" },
      { onlyIfNew: true },
    );
    const result = await create();
    // Pending already prevents reuse. A failed acknowledgement must not turn an
    // actually created account into a reported registration failure.
    await store
      .setJSON(`auth-control/used/${id}.json`, { at: now, status: "completed" })
      .catch(() => {});
    return result;
  } finally {
    await release();
  }
}
export async function consumeInvite(
  store: ProviderLedgerStore,
  code: string,
  email: string,
  now = Date.now(),
) {
  return withInvite(store, code, email, async () => undefined, now);
}
export async function revokeInvite(store: ProviderLedgerStore, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error("INVITE_INVALID");
  const release = await lockPlanJob(store, "account-invites", id);
  try {
    await store.setJSON(`auth-control/revoked/${id}.json`, { at: Date.now() });
  } finally {
    await release();
  }
}
export async function accountWrite<T>(
  store: ProviderLedgerStore,
  owner: string,
  scope: string,
  write: () => Promise<T>,
) {
  const release = await lockPlanJob(store, "account-" + scope, await accountDigest(owner));
  try {
    return await write();
  } finally {
    await release();
  }
}

/** Serialize password attempts across IPs. Only failed attempts wait; there is
 * no persistent account lock that an attacker can use to disable a valid login. */
export async function verifyAccountLogin(
  store: ProviderLedgerStore,
  email: string,
  verify: () => Promise<boolean>,
  now = Date.now(),
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const digest = await accountDigest(email),
    key = `auth-control/login-failures/${Math.floor(now / 3_600_000)}/${digest}.json`;
  let release: () => Promise<void>;
  try {
    release = await lockPlanJob(store, "login-account", digest, now, 30_000);
  } catch (error) {
    if (error instanceof Error && error.message === "PLAN_BUSY")
      throw Error("AUTH_ACCOUNT_RATE_LIMIT");
    throw error;
  }
  try {
    const valid = await verify();
    if (valid) {
      await store.setJSON(key, { failures: 0, at: now });
      return true;
    }
    const previous = (await store.get(key, read)) as { failures: number } | null;
    const failures = Math.min(100, (previous?.failures || 0) + 1);
    await store.setJSON(key, { failures, at: now });
    const delay = Math.min(8_000, Math.max(0, failures - 5) * 1_000);
    if (delay) await wait(delay);
    return false;
  } finally {
    await release();
  }
}

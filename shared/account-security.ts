import type { ProviderLedgerStore } from "./provider-metering.ts";

export type AccountSecurity = {
  version: number;
  disabled?: boolean;
  updatedAt?: string;
  passwordSalt?: string;
  passwordHash?: string;
};
const prefix = (id: string) => {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error("INVALID_ID");
  return `auth-control/security/${id}/versions/`;
};
export async function readAccountSecurity(
  store: ProviderLedgerStore,
  id: string,
): Promise<AccountSecurity> {
  const key = prefix(id);
  if (store.latest) {
    const value = await store.latest<AccountSecurity>(key);
    if (!value) return { version: 0 };
    if (!Number.isSafeInteger(value.version) || value.version < 1)
      throw Error("AUTH_SERVICE_UNAVAILABLE");
    return value;
  }
  const keys = (await store.list({ prefix: key, consistency: "strong" })).blobs
    .map((row) => row.key)
    .filter((k) => /\/\d{10}\.json$/.test(k))
    .sort();
  if (!keys.length) return { version: 0 };
  const value = (await store.get(keys.at(-1)!, {
    type: "json",
    consistency: "strong",
  })) as AccountSecurity | null;
  if (!value || !Number.isSafeInteger(value.version)) throw Error("AUTH_SERVICE_UNAVAILABLE");
  return value;
}
/** One immutable revision changes credentials and revokes every older session
 * atomically. Original user IDs, histories and legacy password records stay intact. */
export async function changeAccountSecurity(
  store: ProviderLedgerStore,
  id: string,
  expected: number,
  password?: { passwordSalt: string; passwordHash: string },
  disabled?: boolean,
) {
  const current = await readAccountSecurity(store, id);
  if (current.version !== expected) throw Error("ACCOUNT_SECURITY_CHANGED");
  const next = {
    ...current,
    ...password,
    ...(disabled === undefined ? {} : { disabled }),
    version: expected + 1,
    updatedAt: new Date().toISOString(),
  };
  await store.setJSON(prefix(id) + String(next.version).padStart(10, "0") + ".json", next, {
    onlyIfNew: true,
  });
  return next;
}

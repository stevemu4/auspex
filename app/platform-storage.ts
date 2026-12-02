import { counted } from "../lib/archive/telemetry";
import { readAccountSecurity } from "../shared/account-security";
import {
  assertHistorySize,
  accountWrite,
  jsonBytes,
  HISTORY_MAX_BYTES,
} from "../shared/account-guards";
import { usageLedger, type UsageReservation } from "./usage-ledger";
import { atomicBlobStore } from "../shared/atomic-blob-store";
import { BLOB_CAPACITY_BYTES, contentLengthBytes } from "./storage-usage";

export type StoredUser = {
  authVersion?: number;
  id: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  failedLoginCount: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StoredSession = {
  authVersion?: number;
  tokenHash: string;
  userId: string;
  email: string;
  createdAt: string;
  expiresAt: string;
};

export type StoredHistoryEntry = {
  id: string;
  createdAt: string;
  brand: string;
  campaignName: string;
  overallConfidence: "high" | "medium" | "low";
  form: Record<string, unknown>;
  result: Record<string, unknown>;
};

export type StoredPlanJob = {
  jobId: string;
  ownerId: string;
  conversationId: string;
  inputHash: string;
  status: "pending" | "running" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  restarts?: number;
};

export type StoredUsage = {
  requestCount: number;
  updatedAt: string;
};

export type StoredStorageUsage = {
  usedBytes: number;
  objectCount: number;
  capacityBytes: number;
  unavailableCount: number;
  calculatedAt: string;
};

function getDataStore() {
  return atomicBlobStore();
}

function base64Url(bytes: Uint8Array) {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function digestKey(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

async function userKey(email: string) {
  return `users/by-email/${await digestKey(email)}.json`;
}

function sessionKey(tokenHash: string) {
  return `sessions/${tokenHash}.json`;
}

function historyKey(ownerId: string) {
  return `history/${ownerId}.json`;
}

function usageKey(ownerId: string, usageDate: string) {
  return `usage/${ownerId}/${usageDate}.json`;
}

function planJobKey(ownerId: string, jobId: string) {
  return `plan-jobs/${ownerId}/${jobId}.json`;
}

async function readJson<T>(key: string): Promise<T | null> {
  const store = getDataStore();
  const value = await counted("blob", "get", key, () =>
    store.get(key, { type: "json", consistency: "strong" }),
  );
  return value ? (value as T) : null;
}

export async function getStoredUser(email: string) {
  const user = await readJson<StoredUser>(await userKey(email));
  if (!user) return null;
  const security = await readAccountSecurity(getDataStore(), user.id);
  return {
    ...user,
    authVersion: security.version,
    disabled: security.disabled === true,
    ...(security.passwordHash && security.passwordSalt
      ? { passwordHash: security.passwordHash, passwordSalt: security.passwordSalt }
      : {}),
  };
}

export async function listStoredUsers() {
  const store = getDataStore();
  const { blobs } = await store.list({
    prefix: "users/by-email/",
    consistency: "strong",
  });
  const users = await Promise.all(
    blobs
      .filter((blob) => blob.key.endsWith(".json"))
      .map((blob) => readJson<StoredUser>(blob.key)),
  );
  return users
    .filter((user): user is StoredUser => Boolean(user))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

// Storage scanning is explicit; rendering admin only reads its last measurement.
export async function getStoredStorageUsageSnapshot(): Promise<StoredStorageUsage | null> {
  return readJson<StoredStorageUsage>("ops-v1/storage-usage.json");
}
export async function refreshStoredStorageUsage() {
  const value = await getStoredStorageUsage();
  await getDataStore().setJSON("ops-v1/storage-usage.json", value);
  return value;
}
export async function getStoredStorageUsage(): Promise<StoredStorageUsage> {
  const store = getDataStore();
  const { blobs } = await store.list({ consistency: "strong" });
  let usedBytes = 0;
  let unavailableCount = 0;
  const concurrency = 8;

  for (let index = 0; index < blobs.length; index += concurrency) {
    const sizes = await Promise.all(
      blobs.slice(index, index + concurrency).map(async ({ key }) => {
        try {
          const metadata = await store.getMetadata(key, {
            consistency: "strong",
          });
          return contentLengthBytes(metadata?.headers);
        } catch {
          return null;
        }
      }),
    );
    sizes.forEach((size) => {
      if (size === null) unavailableCount += 1;
      else usedBytes += size;
    });
  }

  return {
    usedBytes,
    objectCount: blobs.length,
    capacityBytes: BLOB_CAPACITY_BYTES,
    unavailableCount,
    calculatedAt: new Date().toISOString(),
  };
}

export async function createStoredUser(user: StoredUser) {
  const store = getDataStore();
  return accountWrite(store, user.email, "user", async () => {
    const key = await userKey(user.email);
    if (await readJson<StoredUser>(key)) return false;
    // PostgreSQL mutex protects the legacy Blob user record; no account migration.
    await store.setJSON(key, user);
    return true;
  });
}

export async function updateStoredUser(user: StoredUser) {
  const store = getDataStore();
  await store.setJSON(await userKey(user.email), user);
}

export async function putStoredSession(session: StoredSession) {
  const store = getDataStore();
  await store.setJSON(sessionKey(session.tokenHash), session);
}

export async function getStoredSession(tokenHash: string) {
  return readJson<StoredSession>(sessionKey(tokenHash));
}

export async function deleteStoredSession(tokenHash: string) {
  const store = getDataStore();
  await store.delete(sessionKey(tokenHash));
}

export async function getStoredHistory(ownerId: string) {
  return (await readJson<StoredHistoryEntry[]>(historyKey(ownerId))) || [];
}

export async function getStoredUsage(
  ownerId: string,
  usageDate: string,
): Promise<StoredUsage | null> {
  const [legacy, ledger] = await Promise.all([
    readJson<StoredUsage>(usageKey(ownerId, usageDate)),
    usageLedger(getDataStore(), ownerId, usageDate).snapshot(),
  ]);
  return {
    requestCount: Math.max(0, legacy?.requestCount || 0) + ledger.count,
    updatedAt: new Date().toISOString(),
  };
}

export async function putStoredHistory(ownerId: string, entries: StoredHistoryEntry[]) {
  const store = getDataStore();
  const next = entries;
  if (jsonBytes(next) > HISTORY_MAX_BYTES) {
    const previous = await getStoredHistory(ownerId);
    // An already oversized legacy history can be reduced without deleting it all.
    if (jsonBytes(next) >= jsonBytes(previous)) assertHistorySize(next);
  }
  await store.setJSON(historyKey(ownerId), next);
}

export async function getStoredPlanJob(ownerId: string, jobId: string) {
  return readJson<StoredPlanJob>(planJobKey(ownerId, jobId));
}

export async function putStoredPlanJob(job: StoredPlanJob) {
  const store = getDataStore();
  await store.setJSON(planJobKey(job.ownerId, job.jobId), job);
}

export async function reserveStoredUsage(ownerId: string, usageDate: string, limit: number) {
  const legacy = await readJson<StoredUsage>(usageKey(ownerId, usageDate));
  return usageLedger(getDataStore(), ownerId, usageDate).reserve(
    limit,
    Math.max(0, legacy?.requestCount || 0),
  );
}

export async function releaseStoredUsage(
  ownerId: string,
  usageDate: string,
  reservation: UsageReservation,
) {
  await usageLedger(getDataStore(), ownerId, usageDate).refund(reservation);
}

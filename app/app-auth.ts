import { atomicBlobStore } from "../shared/atomic-blob-store";
import { readAccountSecurity } from "../shared/account-security";
import { cookies } from "next/headers";
import { deleteStoredSession, getStoredSession, putStoredSession } from "./platform-storage";

const SESSION_COOKIE = "auspex_session";
const SESSION_DAYS = 30;
// Sites' Workers runtime currently caps Web Crypto PBKDF2 at 100,000 rounds.
const PASSWORD_ITERATIONS = 100_000;

export type AppUser = {
  id: string;
  email: string;
  displayName: string;
};

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string) {
  return value.length >= 5 && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidPassword(value: string) {
  return value.length >= 8 && value.length <= 128;
}

export async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: fromBase64Url(salt),
      iterations: PASSWORD_ITERATIONS,
    },
    key,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}

export function createPasswordSalt() {
  return randomToken(16);
}

export async function passwordsMatch(password: string, salt: string, expectedHash: string) {
  const actual = fromBase64Url(await hashPassword(password, salt));
  const expected = fromBase64Url(expectedHash);
  if (actual.length !== expected.length) return false;
  let mismatch = 0;
  for (let index = 0; index < actual.length; index += 1) {
    mismatch |= actual[index] ^ expected[index];
  }
  return mismatch === 0;
}

export async function createSession(user: AppUser, expectedAuthVersion = 0) {
  const security = await readAccountSecurity(atomicBlobStore(), user.id);
  if (security.disabled || security.version !== expectedAuthVersion)
    throw Error("ACCOUNT_SECURITY_CHANGED");
  const token = randomToken(32);
  const tokenHash = await hashToken(token);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  await putStoredSession({
    authVersion: security.version,
    tokenHash,
    userId: user.id,
    email: user.email,
    createdAt,
    expiresAt,
  });

  if ((await readAccountSecurity(atomicBlobStore(), user.id)).version !== security.version) {
    await deleteStoredSession(tokenHash);
    throw Error("ACCOUNT_SECURITY_CHANGED");
  }
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function clearSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await deleteStoredSession(await hashToken(token));
  }
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
  });
}

export async function sessionCookiePresent(): Promise<boolean> {
  return Boolean((await cookies()).get(SESSION_COOKIE)?.value);
}
export async function getCurrentUser(): Promise<AppUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const row = await getStoredSession(await hashToken(token));
  if (!row) return null;
  if (!Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt) <= Date.now()) {
    await deleteStoredSession(row.tokenHash).catch(() => {});
    return null;
  }
  const security = await readAccountSecurity(atomicBlobStore(), row.userId);
  if (security.disabled || (row.authVersion ?? 0) !== security.version) {
    await deleteStoredSession(row.tokenHash).catch(() => {});
    return null;
  }

  return row
    ? {
        id: row.userId,
        email: row.email,
        displayName: row.email.split("@")[0] || row.email,
      }
    : null;
}

function randomToken(byteLength: number) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return toBase64Url(new Uint8Array(digest));
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const normalized = padded + "=".repeat((4 - (padded.length % 4)) % 4);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

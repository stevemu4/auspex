import { writesPaused } from "./maintenance.ts";
export function storageHealth(
  env: Record<string, string | undefined> = process.env,
  now = Date.now(),
) {
  const backend = env.AUSPEX_DATABASE_BACKEND || "blob",
    paused = writesPaused(env);
  if (backend !== "cloudbase")
    return { backend, paused, credential: "not-applicable", credentialsReady: false };
  const stamp = env.AUSPEX_CLOUDBASE_API_KEY_EXPIRES_AT || "",
    expiry = Date.parse(stamp);
  const credential =
    stamp === "never"
      ? "non-expiring"
      : !Number.isFinite(expiry)
        ? "expiry-unknown"
        : expiry <= now
          ? "expired"
          : expiry - now <= 7 * 86400000
            ? "expiring"
            : "healthy";
  return {
    backend,
    paused,
    credential,
    expiresAt: Number.isFinite(expiry) ? new Date(expiry).toISOString() : null,
    credentialsReady:
      !paused &&
      ["healthy", "non-expiring"].includes(credential) &&
      !!env.AUSPEX_CLOUDBASE_API_KEY &&
      !!env.AUSPEX_CLOUDBASE_ENV_ID &&
      !!env.AUSPEX_CLOUDBASE_NAMESPACE,
  };
}

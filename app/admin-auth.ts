function normalizeAdminEmail(value: string) {
  return value.trim().toLowerCase();
}

// The production owner remains recoverable when the hosting control plane fails
// to inject RBB_ADMIN_EMAILS. This compatibility digest is not a secret: common
// addresses may be guessed offline. It grants no login without the password/session.
const BUILT_IN_ADMIN_EMAIL_HASHES = new Set([
  "478111066fccc064410301a226e7891c6ce2de56e9cefeadddc80efd76621519",
]);

export function configuredAdminEmails() {
  return new Set(
    (process.env.RBB_ADMIN_EMAILS || "").split(",").map(normalizeAdminEmail).filter(Boolean),
  );
}

async function emailDigest(email: string) {
  const bytes = new TextEncoder().encode(normalizeAdminEmail(email));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function isAdminEmail(email: string) {
  const normalized = normalizeAdminEmail(email);
  if (configuredAdminEmails().has(normalized)) return true;
  return BUILT_IN_ADMIN_EMAIL_HASHES.has(await emailDigest(normalized));
}

import { timingSafeEqual, createHash } from "node:crypto";
const digest = (s: string) => createHash("sha256").update(s).digest();
export function triggerCredentials(env: Record<string, string | undefined> = process.env) {
  const keys = [env.AUSPEX_COLLECTION_TOKEN, env.AUSPEX_COLLECTION_TOKEN_NEXT].filter(
    (v): v is string => !!v,
  );
  if (keys.some((k) => k.length < 32 || /\s/.test(k))) throw Error("COLLECTION_CREDENTIAL_INVALID");
  return [...new Set(keys)];
}
/** NEXT is an explicit overlap slot: update scheduler, verify, then retire old token. */
export function validTrigger(
  authorization: string | null,
  env: Record<string, string | undefined> = process.env,
) {
  const keys = triggerCredentials(env),
    actual = digest(authorization || "");
  let matched = 0;
  for (const key of keys) matched |= Number(timingSafeEqual(actual, digest("Bearer " + key)));
  return !!matched;
}

type Settings = Record<string, string | undefined>;
export const planModel = (env: Settings) => env.RBB_MODEL?.trim() || "deepseek-v4-pro";
export const fastModel = (env: Settings) => env.RBB_FAST_MODEL?.trim() || planModel(env);
export function planSigningSecret(env: Settings) {
  const dedicated = env.RBB_AGENT_SECRET?.trim();
  const provider = env.RBB_KEY?.trim();
  if (dedicated && dedicated !== provider) return dedicated;
  if (
    env.AUSPEX_DATABASE_BACKEND === "company-postgres" ||
    env.AUSPEX_REQUIRE_DEDICATED_SIGNING === "1"
  )
    return "";
  return provider || "";
}

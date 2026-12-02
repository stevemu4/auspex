import { dnsFallbackFetch } from "../../shared/dns-fetch.ts";
/** Optional fine-grained credential restricted to Actions write on the private ops repo. */
export function dispatchConfigured() {
  return (
    !!process.env.AUSPEX_GITHUB_ACTIONS_TOKEN &&
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(process.env.AUSPEX_OPS_REPOSITORY || "")
  );
}
export async function dispatchCollection() {
  if (!dispatchConfigured()) return false;
  try {
    const r = await dnsFallbackFetch(fetch, undefined, ["api.github.com"])(
      `https://api.github.com/repos/${process.env.AUSPEX_OPS_REPOSITORY}/actions/workflows/manual-collection.yml/dispatches`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: "Bearer " + process.env.AUSPEX_GITHUB_ACTIONS_TOKEN,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      },
    );
    if (r.status !== 204) throw Error("CLOUD_DISPATCH_FAILED");
    return true;
  } catch {
    throw Error("CLOUD_DISPATCH_FAILED");
  }
}

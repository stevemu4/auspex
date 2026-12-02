import { authenticateXhs, effectiveXhsAccounts } from "../../../../../lib/archive/xhs-ingest";
import { archiveStore } from "../../../../../lib/archive/store";
import { readSharingPolicy } from "../../../../../lib/archive/sharing";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const owner = authenticateXhs(request, process.env),
      store = archiveStore(),
      policy = await readSharingPolicy(store);
    if (
      policy
        ? policy.ownerId !== owner
        : !(
            process.env.NODE_ENV === "development" &&
            process.env.AUSPEX_LOCAL_PREVIEW === "1" &&
            owner === "local-preview"
          )
    )
      throw Error("FORBIDDEN");
    const accounts = await effectiveXhsAccounts(store, owner);
    return Response.json(
      {
        accounts: Object.entries(accounts).map(([entityId, a]) => ({
          entityId,
          brand: a.brand,
          profileUrl: "https://www.xiaohongshu.com/user/profile/" + a.profileId,
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    return Response.json(
      { error: "ACCOUNTS_UNAVAILABLE" },
      { status: code === "UNAUTHORIZED" ? 401 : code === "FORBIDDEN" ? 403 : 503 },
    );
  }
}

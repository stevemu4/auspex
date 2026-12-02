import { traced } from "../../../../lib/archive/telemetry";
import { archiveStore, baseArchiveStore } from "../../../../lib/archive/store";
import { validMonitor, validHealth, deepCheck } from "../../../../lib/ops/status";
import { spendEnabled } from "../../../../shared/spend-budget";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let inflight: ReturnType<typeof deepCheck> | undefined;
async function handleGET(request: Request) {
  const reply = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
  const auth = request.headers.get("authorization");
  if (!validMonitor(auth) && !validHealth(auth)) {
    if (auth || !request.headers.get("cookie")) return reply({ error: "UNAUTHORIZED" }, 401);
    const { getCurrentUser } = await import("../../../app-auth");
    const { isAdminEmail } = await import("../../../admin-auth");
    const user = await getCurrentUser();
    if (!user) return reply({ error: "UNAUTHORIZED" }, 401);
    if (!(await isAdminEmail(user.email))) return reply({ error: "FORBIDDEN" }, 403);
  }
  if (!spendEnabled())
    return reply({ ok: false, code: "SPEND_GATE_DISABLED", spendGateEnabled: false }, 503);
  try {
    // Cross-instance Blob cache + same-instance single flight. Monitor credential is read-only.
    inflight ??= deepCheck(
      baseArchiveStore(),
      () => archiveStore().get("collection-v1/health/probe.json"),
      Date.now(),
      new URL(request.url).searchParams.get("fresh") === "1",
    );
    const result = await inflight;
    return reply(result, result.ok ? 200 : 503);
  } catch {
    return reply({ ok: false, code: "STORAGE_UNAVAILABLE" }, 503);
  } finally {
    inflight = undefined;
  }
}

export function GET(request: Request) {
  return traced("health-deep", () => handleGET(request));
}

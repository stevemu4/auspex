import { baseArchiveStore } from "../../../../lib/archive/store";
import { validMonitor } from "../../../../lib/ops/status";
import { readBalance } from "../../../../lib/ops/balance";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const reply = (v: unknown, status = 200) =>
    Response.json(v, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!validMonitor(request.headers.get("authorization")))
    return reply({ error: "UNAUTHORIZED" }, 401);
  try {
    const balance = await readBalance(baseArchiveStore());
    return reply(balance, balance.state === "unavailable" ? 503 : 200);
  } catch {
    return reply({ state: "unavailable" }, 503);
  }
}

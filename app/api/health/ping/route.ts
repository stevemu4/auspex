import { traced } from "../../../../lib/archive/telemetry";
// Intentionally imports neither authentication, archive storage nor database configuration.
export const dynamic = "force-dynamic";
export function GET() {
  return traced("health-ping", async () =>
    Response.json(
      {
        ok: true,
        service: "auspex",
        revision: process.env.AUSPEX_COMPILED_REVISION || "unversioned",
        at: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    ),
  );
}

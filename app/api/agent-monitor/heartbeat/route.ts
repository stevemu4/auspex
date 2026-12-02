export const dynamic = "force-dynamic";
export async function POST() {
  return Response.json(
    { error: "monitor_moved", url: "https://monitor.auspex-ai.cn/" },
    { status: 410, headers: { "Cache-Control": "private, no-store" } },
  );
}

import { archiveStore, baseArchiveStore } from "../../../../lib/archive/store";
import { handleXhsRequest } from "../../../../lib/archive/xhs-ingest";
import { dayKey } from "../../../../lib/collection/config";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const response = await handleXhsRequest(request, archiveStore);
  if (response.ok)
    await baseArchiveStore()
      .put("operations-v1/xhs.json", {
        date: dayKey(),
        state: "received",
        at: new Date().toISOString(),
      })
      .catch(() => {});
  return response;
}

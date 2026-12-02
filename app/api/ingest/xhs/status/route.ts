import { baseArchiveStore } from "../../../../../lib/archive/store";
import { recordXhsCheck } from "../../../../../lib/archive/xhs-check";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return recordXhsCheck(request, baseArchiveStore());
}

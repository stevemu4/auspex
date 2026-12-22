import { archiveContext, failure, json } from "../../../../lib/archive/access";
import { requirePrivateRoomOwner } from "../../../../lib/archive/private-rooms";
import { archiveEntries } from "../../../../lib/packaging/records";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const ctx = await archiveContext();
    requirePrivateRoomOwner(ctx.user);
    return json(await archiveEntries(ctx.repo));
  } catch (e) {
    return failure(e);
  }
}

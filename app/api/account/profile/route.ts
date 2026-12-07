import { ownsPrivateRooms } from "../../../../lib/archive/private-rooms";
import { archiveContext, json, failure } from "../../../../lib/archive/access";
import { getCurrentUser } from "../../../app-auth";
import { archiveStore, previewEnabled } from "../../../../lib/archive/store";
import { inputJSON } from "../../../../lib/account/input-json";
import { loadProfile, saveProfile } from "../../../../lib/account/profile";
import { readAccountUsage } from "../../../../shared/account-usage";
export const dynamic = "force-dynamic";
async function profileContext() {
  if (previewEnabled()) return archiveContext();
  const user = await getCurrentUser();
  if (!user) throw Error("UNAUTHORIZED");
  return { user, store: archiveStore() };
}
export async function GET(request: Request) {
  try {
    const { user, store } = await profileContext();
    const days = new URL(request.url).searchParams.get("days");
    if (days === null)
      return json({ ...(await loadProfile(store, user.id)), privateRooms: ownsPrivateRooms(user) });
    if (!["1", "7", "30", "90"].includes(days)) return json({ error: "统计周期无效" }, 400);
    if (previewEnabled())
      return json({
        calls: 3,
        input: 4200,
        output: 600,
        measured: 3,
        groups: [{ operation: "research", calls: 3, input: 4200, output: 600 }],
      });
    const report = await readAccountUsage([user.id], {
      days: Number(days),
      accountId: user.id,
      groupOperations: true,
    });
    const u = report.accounts[user.id];
    return json({
      calls: u.requests,
      input: u.input,
      output: u.output,
      measured: u.measured,
      groups: report.groups ?? [],
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    const { user, store } = await profileContext();
    return json(await saveProfile(store, user.id, await inputJSON(request)));
  } catch (e) {
    return failure(e);
  }
}

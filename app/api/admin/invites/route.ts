import { getCurrentUser, isValidEmail, normalizeEmail } from "../../../app-auth";
import { isAdminEmail } from "../../../admin-auth";
import { assertSameOrigin } from "../../../../lib/archive/origin";
import { atomicBlobStore } from "../../../../shared/atomic-blob-store";
import { issueInvite, revokeInvite } from "../../../../shared/account-guards";
import { authError } from "../../auth/guard";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
    if (!(await isAdminEmail(user.email)))
      return Response.json({ error: "需要管理员权限" }, { status: 403 });
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 4096) throw Error("AUTH_BODY_INVALID");
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object") throw Error("AUTH_BODY_INVALID");
    const store = atomicBlobStore();
    if (body.action === "revoke") {
      await revokeInvite(store, typeof body.id === "string" ? body.id : "");
      return Response.json({ ok: true });
    }
    if (body.action !== "issue") throw Error("AUTH_BODY_INVALID");
    const email = normalizeEmail(typeof body.email === "string" ? body.email : "");
    if (!isValidEmail(email) || (await isAdminEmail(email))) throw Error("INVITE_INVALID");
    return Response.json(await issueInvite(store, email), {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return authError(e);
  }
}

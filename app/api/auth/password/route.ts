import {
  getCurrentUser,
  clearSession,
  createPasswordSalt,
  hashPassword,
  passwordsMatch,
  isValidPassword,
} from "../../../app-auth";
import { getStoredUser } from "../../../platform-storage";
import { atomicBlobStore } from "../../../../shared/atomic-blob-store";
import { changeAccountSecurity } from "../../../../shared/account-security";
import { verifyAccountLogin } from "../../../../shared/account-guards";
import { assertSameOrigin } from "../../../../lib/archive/origin";
import { authError } from "../guard";
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
    const raw = await request.text();
    if (raw.length > 4096) throw Error("AUTH_BODY_INVALID");
    const body = JSON.parse(raw);
    if (
      typeof body.currentPassword !== "string" ||
      typeof body.newPassword !== "string" ||
      !isValidPassword(body.currentPassword) ||
      !isValidPassword(body.newPassword)
    )
      throw Error("AUTH_BODY_INVALID");
    const stored = await getStoredUser(user.email);
    if (!stored || stored.id !== user.id)
      return Response.json({ error: "账号不存在" }, { status: 404 });
    const store = atomicBlobStore();
    if (
      !(await verifyAccountLogin(store, user.email, () =>
        passwordsMatch(body.currentPassword, stored.passwordSalt, stored.passwordHash),
      ))
    )
      return Response.json({ error: "当前密码不正确" }, { status: 403 });
    const passwordSalt = createPasswordSalt();
    await changeAccountSecurity(store, user.id, stored.authVersion ?? 0, {
      passwordSalt,
      passwordHash: await hashPassword(body.newPassword, passwordSalt),
    });
    await clearSession();
    return Response.json({ ok: true, signInRequired: true });
  } catch (error) {
    return authError(error);
  }
}

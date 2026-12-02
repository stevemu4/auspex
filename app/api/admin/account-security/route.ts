import {
  getCurrentUser,
  createPasswordSalt,
  hashPassword,
  passwordsMatch,
  isValidPassword,
  normalizeEmail,
} from "../../../app-auth";
import { isAdminEmail } from "../../../admin-auth";
import { getStoredUser, listStoredUsers } from "../../../platform-storage";
import { atomicBlobStore } from "../../../../shared/atomic-blob-store";
import { changeAccountSecurity } from "../../../../shared/account-security";
import { verifyAccountLogin } from "../../../../shared/account-guards";
import { assertSameOrigin } from "../../../../lib/archive/origin";
import { authError } from "../../auth/guard";
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET() {
  try {
    const actor = await getCurrentUser();
    if (!actor) return reply({ error: "请先登录" }, 401);
    if (!(await isAdminEmail(actor.email))) return reply({ error: "需要管理员权限" }, 403);
    return reply({
      users: (await listStoredUsers()).map((user) => ({ id: user.id, email: user.email })),
    });
  } catch (error) {
    return authError(error);
  }
}
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const actor = await getCurrentUser();
    if (!actor) return reply({ error: "请先登录" }, 401);
    if (!(await isAdminEmail(actor.email))) return reply({ error: "需要管理员权限" }, 403);
    const raw = await request.text();
    if (raw.length > 4096) throw Error("AUTH_BODY_INVALID");
    const body = JSON.parse(raw);
    if (
      !["reset", "revoke", "suspend", "enable"].includes(body.action) ||
      typeof body.email !== "string" ||
      typeof body.currentPassword !== "string" ||
      !isValidPassword(body.currentPassword)
    )
      throw Error("AUTH_BODY_INVALID");
    if (
      body.action === "reset" &&
      (typeof body.newPassword !== "string" || !isValidPassword(body.newPassword))
    )
      throw Error("AUTH_BODY_INVALID");
    const own = await getStoredUser(actor.email),
      store = atomicBlobStore();
    if (
      !own ||
      !(await verifyAccountLogin(store, actor.email, () =>
        passwordsMatch(body.currentPassword, own.passwordSalt, own.passwordHash),
      ))
    )
      return reply({ error: "管理员当前密码不正确" }, 403);
    const target = await getStoredUser(normalizeEmail(body.email));
    if (!target) return reply({ error: "账号不存在" }, 404);
    const stateAction = body.action === "suspend" || body.action === "enable";
    if (stateAction || body.expectedVersion !== undefined) {
      if (target.id === actor.id || (await isAdminEmail(target.email)))
        return reply({ error: "此操作仅适用于普通账号。" }, 403);
      if (body.expectedVersion !== target.authVersion)
        return reply({ error: "账号状态已更新，请刷新后重试。" }, 409);
    }
    let password: undefined | { passwordSalt: string; passwordHash: string };
    if (body.action === "reset") {
      const passwordSalt = createPasswordSalt();
      password = { passwordSalt, passwordHash: await hashPassword(body.newPassword, passwordSalt) };
    }
    await changeAccountSecurity(
      store,
      target.id,
      target.authVersion ?? 0,
      password,
      stateAction ? body.action === "suspend" : undefined,
    );
    return reply({ ok: true, signInRequired: target.id === actor.id });
  } catch (error) {
    return authError(error);
  }
}

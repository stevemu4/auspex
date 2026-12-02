import { atomicBlobStore } from "../../../shared/atomic-blob-store";
import { authRateLimit } from "../../../shared/account-guards";
import { assertSameOrigin } from "../../../lib/archive/origin";
export async function guardedAuthBody(request: Request, action: "login" | "register") {
  assertSameOrigin(request);
  await authRateLimit(atomicBlobStore(), request, action);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 4096) throw Error("AUTH_BODY_INVALID");
  const data = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("AUTH_BODY_INVALID");
  return data as { email?: unknown; password?: unknown; inviteCode?: unknown };
}
export function authError(e: unknown) {
  const code = e instanceof Error ? e.message : "";
  if (code === "ACCOUNT_SECURITY_CHANGED")
    return Response.json({ error: "账号安全设置已更新，请重新登录" }, { status: 401 });
  if (code === "CROSS_ORIGIN") return Response.json({ error: "请求来源无效" }, { status: 403 });
  if (code === "AUTH_RATE_LIMIT")
    return Response.json(
      { error: "此网络登录或注册尝试过多，请15分钟后重试" },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  if (code === "AUTH_ACCOUNT_RATE_LIMIT")
    return Response.json(
      { error: "此账号正在处理登录，请稍候重试" },
      { status: 429, headers: { "Retry-After": "8" } },
    );
  if (code === "INVITE_INVALID")
    return Response.json({ error: "邀请码无效、已使用、已撤销，或与邮箱不匹配" }, { status: 403 });
  if (code === "ACCOUNT_EXISTS")
    return Response.json({ error: "这个邮箱已经注册，请直接登录" }, { status: 409 });
  if (code === "PLAN_BUSY")
    return Response.json({ error: "账号操作正在进行，请稍后重试" }, { status: 409 });
  if (e instanceof SyntaxError || code === "AUTH_BODY_INVALID")
    return Response.json({ error: "请求内容无效" }, { status: 400 });
  return Response.json(
    {
      error: "账号服务暂不可用，请稍后重试",
      code: /^(?:DATABASE_[A-Z_0-9]+|AUTH_IP_UNAVAILABLE|ATOMIC_DATABASE_REQUIRED)$/.test(code)
        ? code
        : "AUTH_SERVICE_UNAVAILABLE",
    },
    { status: 503 },
  );
}

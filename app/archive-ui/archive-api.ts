export async function readReply(r: Response) {
  const data = await r.json().catch(() => null);
  const code = data?.code || String(r.status);
  const fallback =
    r.status === 401
      ? "登录已过期，请重新登录后再试"
      : r.status === 403
        ? "当前账号没有访问权限，请联系管理员"
        : r.status === 504
          ? "服务响应超时，内容已保留，请稍后重试"
          : r.status >= 500
            ? "服务暂时不可用，请稍后重试"
            : "未能读取响应，请重新加载";
  if (!r.ok || !data)
    throw Object.assign(new Error(r.status === 401 ? fallback : data?.error || fallback), { code });
  return data;
}
export function connectionMessage(e: unknown) {
  return e instanceof TypeError
    ? "连接中断，请检查网络后重试。"
    : e instanceof Error
      ? e.message
      : "操作失败，请重试。";
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await readReply(
      await fetch(path, {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      }),
    );
  } catch (e) {
    if (e instanceof TypeError) throw Error(connectionMessage(e));
    throw e;
  }
}

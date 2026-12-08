"use client";
import { useEffect, useState, type FormEvent } from "react";
import s from "./account-security-panel.module.css";
import { useRouter } from "next/navigation";
export function AccountSecurityPanel({ admin = false }: { admin?: boolean }) {
  const router = useRouter();
  const [users, setUsers] = useState<{ id: string; email: string }[]>([]),
    [email, setEmail] = useState(""),
    [action, setAction] = useState("reset");
  const [current, setCurrent] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false),
    [confirmAdmin, setConfirmAdmin] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  useEffect(() => {
    if (!admin) return;
    let active = true;
    fetch("/api/admin/account-security", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        if (active) setUsers(data.users);
      })
      .catch((error) => {
        if (active) setError(error.message);
      });
    return () => {
      active = false;
    };
  }, [admin]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    if ((!admin || action === "reset") && password !== confirm) {
      setError("两次输入的新密码不一致");
      return;
    }
    if (admin && !confirmAdmin) {
      setConfirmAdmin(true);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(admin ? "/api/admin/account-security" : "/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: password, email, action }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "操作失败，请重试");
      setCurrent("");
      setPassword("");
      setConfirm("");
      setConfirmAdmin(false);
      if (data.signInRequired) {
        router.replace("/login?notice=password-updated");
        router.refresh();
        return;
      }
      setNotice(
        action === "revoke" ? "该账号的所有登录已退出。" : "密码已重置，旧登录已全部退出。",
      );
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={s.panel} aria-label={admin ? "账号安全管理" : "修改密码"}>
      <header>
        <h2>{admin ? "账号安全管理" : "修改密码"}</h2>
        <p>
          {admin
            ? "重置密码或退出账号的全部登录。操作前需验证你的管理员密码。"
            : "更改后所有设备需要重新登录，方案与历史会继续保留。"}
        </p>
      </header>
      <form onSubmit={submit}>
        {admin && (
          <>
            <label>
              选择账号
              <select
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy}
              >
                <option value="">请选择</option>
                {users.map((user) => (
                  <option key={user.id} value={user.email}>
                    {user.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              操作
              <select
                value={action}
                onChange={(event) => setAction(event.target.value)}
                disabled={busy}
              >
                <option value="reset">重置密码并退出全部登录</option>
                <option value="revoke">退出全部登录</option>
              </select>
            </label>
          </>
        )}
        <label>
          {admin ? "你的管理员密码" : "当前密码"}
          <input
            type="password"
            autoComplete="current-password"
            minLength={8}
            maxLength={128}
            required
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            disabled={busy}
          />
        </label>
        {(!admin || action === "reset") && (
          <>
            <label>
              新密码
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
              />
            </label>
            <label>
              再次输入新密码
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                disabled={busy}
              />
            </label>
          </>
        )}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {confirmAdmin && admin && (
          <p role="status">
            确认对 <strong>{email}</strong> 执行「
            {action === "revoke" ? "退出全部登录" : "重置密码并退出全部登录"}
            」？请再次点击下方按钮确认。
          </p>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button disabled={busy || (admin && !email)}>
            {busy
              ? "正在处理…"
              : admin
                ? confirmAdmin
                  ? action === "revoke"
                    ? "确认退出该账号登录"
                    : "确认重置该账号密码"
                  : action === "revoke"
                    ? "退出该账号全部登录"
                    : "重置该账号密码"
                : "保存新密码"}
          </button>
          {confirmAdmin && (
            <button type="button" disabled={busy} onClick={() => setConfirmAdmin(false)}>
              取消
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

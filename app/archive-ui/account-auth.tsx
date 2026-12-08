"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import s from "./account.module.css";

function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  try {
    const target = new URL(value, window.location.origin);
    return target.origin === window.location.origin ? target.href : "/";
  } catch {
    return "/";
  }
}

export function AccountAuth({ preview = false }: { preview?: boolean }) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [nextPath, setNextPath] = useState("/");
  const [infoNotice, setInfoNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const inv = (params.get("invite") || "").trim();
      const em = (params.get("email") || "").trim();
      const next = safeNext(params.get("next"));
      const notice = params.get("notice");
      setNextPath(next);
      if (em) setEmail(em);
      if (inv) {
        setInviteCode(inv);
        setRegister(true);
      }
      if (notice === "password-updated") {
        setInfoNotice("密码已修改，请使用新密码重新登录。");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || preview) return;
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      const r = await fetch(`/api/auth/${register ? "register" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          password: form.get("password"),
          inviteCode: form.get("inviteCode"),
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "暂时无法登录，请稍后重试。");
      // Inline gates resume the protected page. The explicit login route returns to nextPath.
      if (location.pathname === "/login") location.assign(nextPath);
      else location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className={s.authShell}>
      <header className={s.authHeader}>
        <Link href="/">⟁ AUSPEX</Link>
        <span>你的私人研究空间</span>
      </header>
      <main className={s.authLayout}>
        <section className={s.authStory}>
          <p className={s.eyebrow}>ONE ACCOUNT. YOUR ENTIRE ARCHIVE.</p>
          <h1>
            每一条线索，
            <br />
            都有自己的归处。
          </h1>
          <p>一个 AUSPEX 账号，连接档案柜、案例阅读、分析方案和历史记录。</p>
          <div className={s.colorFolders} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className={s.authFeatures}>
            <span>共享案例</span>
            <span>云端方案</span>
            <span>证据可追溯</span>
          </div>
        </section>
        <section className={s.authCard} aria-labelledby="account-auth-title">
          <p className={s.eyebrow}>AUSPEX ACCOUNT</p>
          <h2 id="account-auth-title">{register ? "凭邀请码创建账号" : "欢迎回来"}</h2>
          <p>登录后阅览共享案例库。你的分析方案与历史仅本人可见。</p>
          <div className={s.authSwitch} aria-label="账户操作">
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={register === value}
                disabled={busy}
                onClick={() => {
                  setRegister(value);
                  setError("");
                }}
              >
                {value ? "注册" : "登录"}
              </button>
            ))}
          </div>
          {infoNotice && (
            <p role="status" className={s.notice}>
              {infoNotice}
            </p>
          )}
          <form onSubmit={submit}>
            <label htmlFor="account-email">邮箱地址</label>
            <input
              id="account-email"
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={preview || busy}
            />
            <label htmlFor="account-password">密码</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                id="account-password"
                name="password"
                type={showPassword ? "text" : "password"}
                minLength={register ? 8 : 1}
                maxLength={128}
                required
                autoComplete={register ? "new-password" : "current-password"}
                placeholder={register ? "至少 8 个字符" : "输入密码"}
                disabled={preview || busy}
                style={{ flex: 1 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                disabled={preview || busy}
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
              >
                {showPassword ? "隐藏" : "显示"}
              </button>
            </div>
            {register && (
              <>
                <label htmlFor="account-invite">邀请码</label>
                <input
                  id="account-invite"
                  name="inviteCode"
                  required
                  minLength={32}
                  maxLength={32}
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  disabled={preview || busy}
                />
                <p>
                  请使用管理员提供的专属邀请链接或一次性邀请码。忘记密码时可联系管理员协助重置。
                </p>
              </>
            )}
            {error && (
              <p role="alert" className={s.authError}>
                {error}
              </p>
            )}
            <button className={s.primaryButton} disabled={busy || preview}>
              {busy ? "正在处理…" : register ? "创建账号并进入" : "登录 AUSPEX"}
            </button>
          </form>
          {preview ? (
            <p className={s.notice}>
              这是登录页预览，不提交真实邮箱或密码。<Link href="/">返回演示档案柜 →</Link>
            </p>
          ) : (
            <p className={s.authFootnote}>使用已有 AUSPEX 邮箱账号即可，无需重复注册。</p>
          )}
        </section>
      </main>
    </div>
  );
}

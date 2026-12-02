"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import s from "./account.module.css";

export function AccountAuth({ preview = false }: { preview?: boolean }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
      // Inline gates resume the protected page. The explicit login route returns home.
      if (location.pathname === "/login") location.assign("/");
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
              disabled={preview || busy}
            />
            <label htmlFor="account-password">密码</label>
            <input
              id="account-password"
              name="password"
              type="password"
              minLength={8}
              maxLength={128}
              required
              autoComplete={register ? "new-password" : "current-password"}
              placeholder={register ? "至少 8 个字符" : "输入密码"}
              disabled={preview || busy}
            />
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
                  disabled={preview || busy}
                />
                <p>请向管理员获取绑定此邮箱的一次性邀请码。邮箱尚未验证，暂不提供自动找回密码。</p>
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

"use client";
import { useState, type FormEvent } from "react";
import s from "./archive-access-panel.module.css";
export function InvitePanel() {
  const [email, setEmail] = useState(""),
    [id, setId] = useState(""),
    [code, setCode] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function act(action: "issue" | "revoke", e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    if (action === "issue") {
      setCode("");
      setId("");
    }
    try {
      const r = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, email, id }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || "操作失败");
      if (action === "issue") {
        setId(d.id);
        setCode(d.code);
        setNotice("仅供此邮箱使用一次，7天后失效。请保存邀请码和撤销编号。");
      } else {
        setCode("");
        setNotice("邀请码已撤销；已经注册的账号不受影响。");
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={s.panel} aria-labelledby="invite-title">
      <h2 id="invite-title">邀请码注册</h2>
      <p>只邀请你允许阅览共享案例的人。私人方案仍仅本人可见。</p>
      <form onSubmit={(e) => void act("issue", e)}>
        <label>
          受邀邮箱
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />
        </label>
        <button disabled={busy}>生成7天邀请码</button>
      </form>
      {code && (
        <p>
          邀请码（仅显示此次）：<code>{code}</code>
        </p>
      )}
      <form onSubmit={(e) => void act("revoke", e)}>
        <label>
          撤销编号
          <input
            required
            pattern="[a-f0-9]{64}"
            value={id}
            onChange={(e) => setId(e.target.value)}
            disabled={busy}
          />
        </label>
        <button disabled={busy || !id}>撤销邀请码</button>
      </form>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

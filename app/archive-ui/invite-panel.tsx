"use client";
import { useState, type FormEvent } from "react";
import s from "./archive-access-panel.module.css";

type IssuedInvite = { email: string; code: string; id: string };

export function InvitePanel() {
  const [email, setEmail] = useState(""),
    [revokeId, setRevokeId] = useState(""),
    [issued, setIssued] = useState<IssuedInvite | null>(null),
    [copied, setCopied] = useState(""),
    [confirmRevoke, setConfirmRevoke] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("复制失败，请手动选中复制。");
    }
  }

  async function act(action: "issue" | "revoke", e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (action === "revoke" && !confirmRevoke) {
      setConfirmRevoke(true);
      return;
    }
    setBusy(true);
    setNotice("");
    setError("");
    if (action === "issue") {
      setIssued(null);
      setConfirmRevoke(false);
    }
    try {
      const r = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, email, id: revokeId }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || "操作失败");
      if (action === "issue") {
        setIssued({ email: email.trim(), code: d.code, id: d.id });
        setNotice("仅供此邮箱使用一次，7 天后失效。建议直接复制邀请链接发给受邀人。");
      } else {
        if (issued?.id === revokeId) setIssued(null);
        setRevokeId("");
        setConfirmRevoke(false);
        setNotice("邀请码已撤销；已经注册的账号不受影响。");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  const inviteUrl =
    issued && typeof window !== "undefined"
      ? `${window.location.origin}/login?invite=${encodeURIComponent(issued.code)}&email=${encodeURIComponent(issued.email)}`
      : "";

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
        <button disabled={busy}>{busy ? "正在生成…" : "生成 7 天邀请码"}</button>
      </form>
      {issued && (
        <div className={s.casePicker}>
          <p>
            受邀邮箱：<strong>{issued.email}</strong>
          </p>
          <p>
            邀请码（仅本次展示）：<code>{issued.code}</code>
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <button type="button" onClick={() => void copyText(inviteUrl || issued.code, "link")}>
              {copied === "link" ? "已复制邀请链接 ✓" : "复制一键注册链接"}
            </button>
            <button type="button" onClick={() => void copyText(issued.code, "code")}>
              {copied === "code" ? "已复制邀请码 ✓" : "复制邀请码"}
            </button>
            <button type="button" onClick={() => void copyText(issued.id, "id")}>
              {copied === "id" ? "已复制撤销编号 ✓" : "复制撤销编号（备用）"}
            </button>
          </div>
        </div>
      )}
      <details style={{ marginTop: 12 }}>
        <summary>撤销已发放的邀请码</summary>
        <form onSubmit={(e) => void act("revoke", e)} style={{ marginTop: 8 }}>
          <label>
            撤销编号（64 位十六进制）
            <input
              required
              pattern="[a-f0-9]{64}"
              value={revokeId}
              onChange={(e) => {
                setRevokeId(e.target.value.trim());
                setConfirmRevoke(false);
              }}
              disabled={busy}
            />
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button disabled={busy || !revokeId}>
              {busy ? "正在撤销…" : confirmRevoke ? "确认撤销该邀请码" : "撤销邀请码"}
            </button>
            {confirmRevoke && (
              <button type="button" disabled={busy} onClick={() => setConfirmRevoke(false)}>
                取消
              </button>
            )}
          </div>
        </form>
      </details>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

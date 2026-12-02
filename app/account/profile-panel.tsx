"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { Profile } from "../../lib/account/profile";
import s from "../archive-ui/account.module.css";
async function thumbnail(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw Error("请选择 8 MB 以内的 JPG、PNG 或 WebP 图片。");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 112;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("浏览器暂时无法处理图片。");
    const side = Math.min(image.width, image.height);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 112, 112);
    ctx.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      112,
      112,
    );
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    image.close();
  }
}

type Totals = {
  calls: number;
  input: number;
  output: number;
  measured: number;
  groups: { operation: string; calls: number; input: number; output: number }[];
};
const names: Record<string, string> = {
  studio: "AI 创作室",
  brief: "分析方案",
  research: "公开研究",
  reverse: "案例反推",
  extract: "材料提取",
  "calendar-insights": "日历问 AI",
  collection: "采集",
};
export function ProfilePanel({ initial }: { initial: Profile }) {
  const [form, setForm] = useState(initial),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [days, setDays] = useState(7),
    [retry, setRetry] = useState(0),
    [usage, setUsage] = useState<Totals | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/account/profile?days=" + days, { cache: "no-store", signal: c.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (!c.signal.aborted) {
          setUsage(data);
          setError("");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [days, retry]);
  async function choose(f?: File) {
    if (!f) return;
    setBusy(true);
    try {
      const avatar = await thumbnail(f);
      setForm((old) => ({ ...old, avatar }));
      setNotice("头像已选好，保存后生效。");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch("/api/account/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await r.json();
      if (!r.ok)
        throw Error(
          r.status === 409 ? "资料已在其他页面更新，请刷新后重试。" : d.error || "保存失败",
        );
      setForm(d);
      window.dispatchEvent(new Event("auspex-profile-updated"));
      router.refresh();
      setNotice("个人资料已保存。");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.grid}>
      <section className={s.card}>
        <h2>编辑个人资料</h2>
        <form className={s.profileForm} onSubmit={save}>
          <fieldset disabled={busy}>
            <div>
              {form.avatar && <img width="56" height="56" src={form.avatar} alt="头像预览" />}{" "}
              <button type="button" onClick={() => file.current?.click()}>
                更换头像
              </button>{" "}
              {form.avatar && (
                <button type="button" onClick={() => setForm({ ...form, avatar: "" })}>
                  恢复默认头像
                </button>
              )}
            </div>
            <input
              hidden
              ref={file}
              aria-label="选择头像图片"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void choose(f);
              }}
            />
            <label>
              昵称{" "}
              <input
                maxLength={32}
                placeholder="留空使用登录账号名称"
                value={form.nickname}
                onChange={(e) => setForm({ ...form, nickname: e.target.value })}
              />
            </label>
            <button>保存资料</button>
          </fieldset>
          <p role="status">{notice}</p>
        </form>
      </section>
      <section className={s.card}>
        <h2>我的 Token 用量</h2>
        <label>
          统计周期{" "}
          <select
            value={days}
            onChange={(e) => {
              setUsage(null);
              setError("");
              setDays(Number(e.target.value));
            }}
          >
            {[1, 7, 30, 90].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "今天" : "近 " + n + " 天"}
              </option>
            ))}
          </select>
        </label>
        {error ? (
          <p role="alert">
            {error}{" "}
            <button
              onClick={() => {
                setError("");
                setRetry((n) => n + 1);
              }}
            >
              重试
            </button>
          </p>
        ) : usage ? (
          <>
            <p>
              输入 {usage.input.toLocaleString()} · 输出 {usage.output.toLocaleString()} Token ·{" "}
              {usage.calls} 次调用
            </p>
            {usage.groups.map((g) => (
              <p key={g.operation}>
                {names[g.operation] ?? g.operation} · {g.calls} 次 ·{" "}
                {(g.input + g.output).toLocaleString()} Token
              </p>
            ))}
            {usage.calls > usage.measured && (
              <small>{usage.calls - usage.measured} 次调用缺少用量回执</small>
            )}
          </>
        ) : (
          <p>正在读取本人用量…</p>
        )}
      </section>
    </div>
  );
}

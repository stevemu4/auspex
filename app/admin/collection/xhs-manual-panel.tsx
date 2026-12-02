"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ManualView } from "../../../lib/archive/xhs-manual";
import s from "./view.module.css";
const labels = {
  queued: "等待 Mac 接单",
  running: "Mac 正在巡检",
  done: "巡检完成",
  partial: "部分完成",
  failed: "巡检失败",
  unconfirmed: "未收到完成回执",
};
const reasons: Record<string, string> = {
  OPENCLI_LOGIN_REQUIRED: "请在采集 Mac 的 Chrome 里登录小红书。",
  OPENCLI_PLATFORM_RESTRICTED: "小红书要求验证，请在采集 Mac 上手动处理。",
  OPENCLI_BROWSER_UNAVAILABLE: "请检查采集 Mac 上的 Chrome。",
  INCOMPLETE_NOTES: "部分笔记未能完整读取。",
  PUSH_INCOMPLETE: "仍有笔记等待投递。",
  COLLECTOR_FAILED: "请检查本机采集器的运行记录。",
};
const endpoint = "/api/admin/xhs-manual";
const time = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export default function XhsManualPanel() {
  const [job, setJob] = useState<ManualView | null | undefined>(undefined),
    [error, setError] = useState(""),
    [sending, setSending] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const r = await fetch(endpoint, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || "暂时无法读取巡检状态");
      if (n === seq.current) {
        setJob(j.job);
        setError("");
      }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, []);
  const waiting = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(id);
    };
  }, [load]);
  useEffect(() => {
    if (!waiting) return;
    const update = () => {
      if (document.visibilityState === "visible") void load();
    };
    const id = setInterval(update, 10000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, [waiting, load]);
  async function start() {
    seq.current++;
    setSending(true);
    setError("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: job?.version ?? 0 }),
      });
      const j = await r.json();
      if (r.status === 409) {
        await load();
        return;
      }
      if (!r.ok) throw Error(j.error || "请求未送达");
      setJob(j.job);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  const result = job?.result;
  return (
    <section className={s.xhsManual} aria-label="小红书品牌巡检" id="xhs">
      <h2>小红书品牌巡检</h2>
      <p>由采集 Mac 检查品牌官方账号。采集 Mac 醒着且联网时，空闲期间约每 5 分钟检查一次新任务。</p>
      <div>
        <button type="button" onClick={start} disabled={sending || waiting || job === undefined}>
          {sending ? "正在提交…" : "立即巡检小红书"}
        </button>
        <button type="button" disabled={sending} onClick={() => void load()}>
          刷新巡检状态
        </button>
      </div>
      {job && (
        <p role="status">
          <strong>{labels[job.status]}</strong> ·{" "}
          {time(job.finishedAt ?? job.startedAt ?? job.createdAt)}
          {job.status === "queued" && " · 可以关闭页面，Mac 上线后会执行。"}
          {job.status === "unconfirmed" && " · 请确认 Mac 在线后再发起巡检。"}
          {result && (
            <>
              <br />
              已检查 {result.accountsChecked}/{result.totalAccounts} 个账号 · 新笔记{" "}
              {result.newNotes} 条 · 已推送 {result.pushed} 条
              {result.pending > 0 && ` · 待推送 ${result.pending} 条`}
              {result.detailsLimited && " · 已达到今日详情读取额度"}
              {result.code && (
                <>
                  <br />
                  {reasons[result.code] || `采集器返回 ${result.code}`}
                </>
              )}
            </>
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

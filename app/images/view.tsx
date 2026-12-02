"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Job } from "../../lib/image-pipeline/state";
import s from "./view.module.css";
type Data = {
  jobs: Job[];
  worker: { online: boolean; model: string; runtime: string };
  coverage: { id: string; title: string; month: string; count: number }[];
  review: {
    id: string;
    caseId: string;
    title: string;
    caption: string;
    group: string;
    reason: string;
    sourceUrl: string;
  }[];
  usage: { requests: number; tokens: number };
};
const status: Record<string, string> = {
  queued: "等待处理",
  running: "正在处理",
  done: "已完成",
  review: "待补 / 待复核",
  error: "失败",
  paused: "已暂停",
  cancelled: "已停止",
};
export default function ImageJobs() {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/image-jobs", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message || "状态暂时不可用");
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const id = setInterval(() => void refresh(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [refresh]);
  async function act(body: object) {
    setBusy(true);
    try {
      const r = await fetch("/api/image-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw Error((await r.json()).error);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const job = data?.jobs[0],
    active = job && ["queued", "running", "paused"].includes(job.status),
    done = job?.items.filter((i) => !["queued", "running"].includes(i.status)).length || 0;
  return (
    <main className={s.page}>
      <header>
        <div>
          <p>AUSPEX / IMAGE LIBRARY</p>
          <h1>活动图片补全</h1>
          <p>从原始报道找到图片，识别包材、周边与活动画面。</p>
        </div>
        <Link href="/calendar">返回营销日历 ↗</Link>
      </header>
      <section className={s.panel}>
        <div className={s.heading}>
          <h2>后台任务</h2>
          <span data-online={data?.worker.online}>
            {!data ? "正在连接后台…" : data.worker.online ? "● 后台在线" : "○ 后台未连接"}
          </span>
        </div>
        <p>
          本地预览 · {data?.worker.model || "DeepSeek"} · 关闭网页或 Codex
          后，已启动的后台仍会继续处理。
        </p>
        {data && !data.worker.online && (
          <p>请运行本地「启动 AUSPEX 图片预览.command」，任务会从已保存的位置继续。</p>
        )}
        <div className={s.stats}>
          <div>
            <b>
              {data?.coverage.filter((c) => c.count > 0).length || 0} / {data?.coverage.length || 0}
            </b>
            <span>已有图片的活动</span>
          </div>
          <div>
            <b>{data?.coverage.reduce((n, c) => n + c.count, 0) || 0}</b>
            <span>已归档图片</span>
          </div>
          <div>
            <b>{data?.review.length || 0}</b>
            <span>候选图片待复核</span>
          </div>
          <div>
            <b>{data?.usage.requests || 0}</b>
            <span>已记录成功请求 · {data?.usage.tokens.toLocaleString() || 0} Token</span>
          </div>
        </div>
        <div className={s.actions}>
          <button
            disabled={busy || !!active || !data?.worker.online}
            onClick={() => act({ action: "start" })}
          >
            为全部案例检查并补图
          </button>
          {active && job.status !== "paused" && (
            <button disabled={busy} onClick={() => act({ action: "cancel", id: job.id })}>
              停止后续处理
            </button>
          )}
          {job?.status === "paused" && (
            <>
              <button disabled={busy} onClick={() => act({ action: "resume", id: job.id })}>
                恢复任务
              </button>
              <button disabled={busy} onClick={() => act({ action: "cancel", id: job.id })}>
                结束任务
              </button>
            </>
          )}
        </div>
        <small>
          已有图片自动去重。DS
          初筛通过的原来源配图会标明机器初筛；新找到的来源、匹配不确定的图保留待复核，不改活动事实与日期。请求遇到鉴权、余额或限流错误会暂停。
        </small>
        {error && <p role="alert">{error}</p>}
      </section>
      {job && (
        <section className={s.panel}>
          <div className={s.heading}>
            <h2>
              {status[job.status]} · {done} / {job.items.length} 场
            </h2>
            <small>每 5 秒更新</small>
          </div>
          <progress value={done} max={job.items.length} />
          <div className={s.rows}>
            {job.items.map((item) => (
              <div className={s.row} key={item.caseId}>
                <div>
                  <Link
                    href={`/calendar?case=${item.caseId}&month=${data?.coverage.find((c) => c.id === item.caseId)?.month || "2026-09"}`}
                  >
                    {item.title} ↗
                  </Link>
                  <small>{item.note || "等待检查原始报道"}</small>
                </div>
                <div>
                  <span>{status[item.status]}</span>
                  {!active && ["error", "review"].includes(item.status) && (
                    <button
                      disabled={busy || !data?.worker.online}
                      onClick={() => act({ action: "start", caseId: item.caseId })}
                    >
                      重试此案例
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      {!!data?.review.length && (
        <section className={s.panel}>
          <h2>需要确认的候选图</h2>
          <p>尚未放进营销日历。请先核对来源和活动批次。</p>
          {data.review.map((r) => (
            <ReviewCard key={r.id} row={r} busy={busy} onAction={act} />
          ))}
        </section>
      )}
    </main>
  );
}

function ReviewCard({
  row: r,
  busy,
  onAction,
}: {
  row: Data["review"][number];
  busy: boolean;
  onAction: (body: object) => Promise<void>;
}) {
  const [caption, setCaption] = useState(r.caption),
    [group, setGroup] = useState(r.group);
  return (
    <div className={s.reviewRow}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/image-jobs?asset=${r.id}`} alt={r.caption} loading="lazy" />
      <div>
        <strong>{r.title}</strong>
        <small>{r.reason}</small>
        <label>
          图片分类
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            {["包材", "周边", "产品", "主视觉", "活动机制"].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label>
          图注
          <textarea
            aria-label={`${r.title}图注`}
            maxLength={300}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </label>
        <a href={r.sourceUrl} target="_blank" rel="noreferrer">
          核对来源 ↗
        </a>
        <div className={s.actions}>
          <button
            disabled={busy || !caption.trim()}
            onClick={() => onAction({ action: "approve", id: r.id, caption, group })}
          >
            确认归入活动
          </button>
          <button disabled={busy} onClick={() => onAction({ action: "reject", id: r.id })}>
            排除此图
          </button>
        </div>
      </div>
    </div>
  );
}

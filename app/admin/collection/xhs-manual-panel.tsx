"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCw, SlidersHorizontal } from "lucide-react";
import { BeijingClock, DashboardCalendar } from "./dashboard-calendar";
import type { ReactNode } from "react";
import type { XhsUsage } from "../../../lib/archive/xhs-usage";
import type { ManualView } from "../../../lib/archive/xhs-manual";
import s from "./view.module.css";
const labels = {
  queued: "等待公司服务器接单",
  running: "公司服务器正在巡检",
  done: "巡检完成",
  partial: "部分完成",
  failed: "巡检失败",
  unconfirmed: "未收到完成回执",
};
const reasons: Record<string, string> = {
  OPENCLI_LOGIN_REQUIRED: "请在公司服务器的 Chrome 里登录小红书。",
  OPENCLI_PLATFORM_RESTRICTED: "小红书要求验证，请在公司服务器上手动处理。",
  OPENCLI_BROWSER_UNAVAILABLE: "请检查公司服务器上的 Chrome。",
  OPENCLI_TIMEOUT: "小红书页面加载超时，可稍后重试。",
  OPENCLI_FORMAT: "页面结构返回异常，请检查采集器版本。",
  OPENCLI_READ_FAILED: "读取笔记内容失败，请稍后重试。",
  ACCOUNT_ALLOWLIST_UNAVAILABLE: "采集器暂时无法拉取品牌账号列表。",
  NO_MATCHING_ACCOUNT: "未找到匹配的品牌账号配置。",
  STATUS_REPORT_FAILED: "采集完成但状态回传失败。",
  CANCELLED_BY_ADMIN: "本次排队任务已由管理员取消。",
  INCOMPLETE_NOTES: "部分笔记未能完整读取。",
  PUSH_INCOMPLETE: "仍有笔记等待投递。",
  COLLECTOR_FAILED: "请检查公司采集器的运行记录。",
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
export default function XhsManualPanel({ children }: { children?: ReactNode }) {
  const [job, setJob] = useState<ManualView | null | undefined>(undefined),
    [error, setError] = useState(""),
    [sending, setSending] = useState(false);
  const [usage, setUsage] = useState<XhsUsage | null>(null);
  const [day, setDay] = useState("");
  const [cap, setCap] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const r = await fetch(endpoint + (day ? "?day=" + encodeURIComponent(day) : ""), {
        cache: "no-store",
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || "暂时无法读取巡检状态");
      if (n === seq.current) {
        setJob(j.job);
        setUsage(j.usage);
        setError("");
      }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    }
  }, [day]);
  const waiting = job?.status === "queued" || job?.status === "running";
  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(id);
    };
  }, [load]);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") void load();
    };
    const id = setInterval(update, waiting ? 10000 : 30000);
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
        body: JSON.stringify({
          version: job?.version ?? 0,
          ...(usage ? { detailLimit: Number(amount || usage.remaining) } : {}),
        }),
      });
      const j = await r.json();
      if (r.status === 409) {
        setNotice("任务状态已更新，已自动刷新。");
        await load();
        return;
      }
      if (!r.ok) throw Error(j.error || "请求未送达");
      setJob(j.job);
      setAmount("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  async function cancelQueued() {
    if (!job || job.status !== "queued") return;
    seq.current++;
    setSending(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", version: job.version }),
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || "取消未完成");
      setJob(j.job);
      setNotice("已取消排队任务。");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  async function saveLimit() {
    if (!usage) return;
    setSending(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "limit", limit: Number(cap), previous: usage.limit }),
      });
      const data = await r.json();
      if (!r.ok) {
        if (r.status === 409) await load();
        throw Error(data.error || "保存失败");
      }
      setCap(null);
      setNotice("每日上限已保存");
      setEditing(false);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  const manualAmount = Number(amount || usage?.remaining || 0);
  const validAmount =
    !usage ||
    (Number.isSafeInteger(manualAmount) && manualAmount > 0 && manualAmount <= usage.remaining);
  const result = job?.result;
  return (
    <section className={s.xhsManual} aria-label="小红书品牌巡检" id="xhs">
      <div className={s.mainPane}>
        <header className={s.paneTitle}>
          <h2>采集总览</h2>
          <Link href="/admin/collection/brands">品牌官号看板 →</Link>
          <button className={s.refresh} aria-label="刷新巡检状态" onClick={() => void load()}>
            <RotateCw size={17} />
          </button>
        </header>
        {usage && (
          <section className={s.summaryCard}>
            <header>
              <h3>小红书品牌巡检</h3>
              <span>{usage.day.replaceAll("-", " / ")}</span>
            </header>
            <dl>
              <div>
                <dt>新接收笔记</dt>
                <dd>
                  {usage.stored}
                  <small>条 · 其中 {usage.committed ?? "—"} 条已入卷</small>
                </dd>
              </div>
              <div>
                <dt>详情读取</dt>
                <dd>
                  {usage.used}
                  <small>次</small>
                </dd>
              </div>
              <div>
                <dt>
                  <a href="#collection-runs" className={s.runLink}>
                    巡检轮次 ↘
                  </a>
                </dt>
                <dd>
                  {usage.runs.length}
                  <small>轮</small>
                </dd>
              </div>
            </dl>
          </section>
        )}
        {children}
        {usage && (
          <section tabIndex={-1} id="collection-runs" className={s.quotaHistory}>
            <header>
              <h3>巡检记录</h3>
              <span>北京时间</span>
            </header>
            {usage.runs.length ? (
              <ul>
                {usage.runs.map((r) => {
                  const clock = (at: string) =>
                    new Date(at).toLocaleTimeString("zh-CN", {
                      timeZone: "Asia/Shanghai",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    });
                  const crossed =
                    r.finish &&
                    new Date(Date.parse(r.finish) + 8 * 3600000).toISOString().slice(0, 10) !==
                      usage.day;
                  return (
                    <li key={r.start}>
                      <strong>{r.manual ? "手动巡检" : "自动巡检"}</strong>
                      <span className={s.runTime}>
                        {clock(r.start)}
                        <span aria-label="至"> – </span>
                        {r.finish
                          ? crossed
                            ? time(Date.parse(r.finish))
                            : clock(r.finish)
                          : "尚无结束回执"}
                      </span>
                      <span className={s.runCounts}>
                        {r.finish && `发现 ${r.found} 条 · 已推送 ${r.pushed} 条`}
                        {r.failed && " · 有异常"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>这个日期没有运行记录。</p>
            )}
          </section>
        )}
      </div>
      <aside className={s.sidePane}>
        <h2 className={s.sideTitle}>巡检日程</h2>
        {usage && (
          <section className={s.manualBox}>
            <header>
              <h3>手动巡检</h3>
              <button
                type="button"
                className={s.settingsButton}
                aria-expanded={editing}
                onClick={() => {
                  setEditing(!editing);
                  setCap(null);
                  setNotice("");
                }}
              >
                <SlidersHorizontal size={14} /> 调整上限
              </button>
            </header>
            <div className={s.quotaLine}>
              <span>
                今日手动可用 <strong>{usage.remaining}</strong> 次
              </span>
              <span>
                已用 {usage.todayUsed} / {usage.limit} 次
              </span>
            </div>
            <progress
              aria-label="今日详情读取额度使用比例"
              value={Math.min(usage.todayUsed, usage.limit)}
              max={usage.limit || 1}
            />
            {editing && (
              <form
                className={s.quotaControls}
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveLimit();
                }}
              >
                <label>
                  每日总上限（次）{" "}
                  <input
                    aria-label="每日总上限"
                    type="number"
                    min="0"
                    step="1"
                    value={cap ?? String(usage.limit)}
                    onChange={(e) => {
                      setCap(e.target.value);
                      setNotice("");
                    }}
                  />
                </label>
                <button
                  disabled={
                    sending ||
                    cap == null ||
                    cap === "" ||
                    !Number.isSafeInteger(Number(cap)) ||
                    Number(cap) < 0 ||
                    Number(cap) === usage.limit
                  }
                >
                  保存上限
                </button>
              </form>
            )}
            {notice && <p role="status">{notice}</p>}
            {usage.remaining > 0 && (
              <div className={s.quotaControls}>
                <label>
                  本次最多读{" "}
                  <input
                    aria-label="本次手动最多读取篇数"
                    type="number"
                    min={1}
                    max={usage.remaining}
                    value={amount}
                    placeholder={String(usage.remaining)}
                    disabled={waiting}
                    onChange={(e) => setAmount(e.target.value)}
                  />{" "}
                  篇
                </label>
                <button
                  className={s.startButton}
                  type="button"
                  onClick={start}
                  disabled={sending || waiting || job === undefined || !validAmount}
                >
                  {waiting ? "巡检已提交" : sending ? "正在提交…" : "立即巡检小红书"}
                </button>
              </div>
            )}
            {usage.remaining > 0 && amount && !validAmount && (
              <p role="alert" className={s.error}>
                请输入 1 到 {usage.remaining} 之间的整数。
              </p>
            )}
            <p className={s.manualHint}>
              {usage.remaining === 0
                ? "今日额度已用完，可调整上限或等到明日零点。"
                : "自动和手动共用额度，每天北京时间零点重置。"}
            </p>
          </section>
        )}
        {job?.status === "queued" && (
          <button type="button" disabled={sending} onClick={() => void cancelQueued()}>
            取消排队
          </button>
        )}
        <BeijingClock />
        {usage && (
          <DashboardCalendar today={usage.today} selected={day || usage.today} onSelect={setDay} />
        )}
        {!usage && (
          <button
            className={s.startButton}
            type="button"
            onClick={start}
            disabled={sending || waiting || job === undefined}
          >
            {sending ? "正在提交…" : "立即巡检小红书"}
          </button>
        )}
        {job && (
          <p role="status">
            <strong>
              {job.result?.code === "CANCELLED_BY_ADMIN"
                ? "排队已取消"
                : job.status === "unconfirmed" && !job.startedAt
                  ? "排队已超时，可重新发起"
                  : labels[job.status]}
            </strong>{" "}
            · {time(job.finishedAt ?? job.startedAt ?? job.createdAt)}
            {job.status === "queued" && " · 可以关闭页面，公司采集器接单后会执行。"}
            {job.status === "unconfirmed" && " · 请确认公司采集器在线后再发起巡检。"}
            {job.detailLimit != null && ` · 本次上限 ${job.detailLimit} 篇`}
            {result && (
              <>
                <br />
                已检查 {result.accountsChecked}/{result.totalAccounts} 个账号 · 新笔记{" "}
                {result.newNotes} 条 · 已接收 {result.pushed} 条（核实和入卷另计）
                {result.pending > 0 && ` · 待推送 ${result.pending} 条`}
                {result.detailsLimited &&
                  (result.dayExhausted ? " · 今日详情额度已用完" : " · 本轮详情读取受限")}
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
      </aside>
    </section>
  );
}

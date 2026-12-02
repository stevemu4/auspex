"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  Clock3,
  Cloud,
  LockKeyhole,
  RefreshCw,
  Server,
  ShieldCheck,
  WifiOff,
} from "./icons";
import type { Packet } from "../../../shared/agent-monitor";
type Data = {
  serverTime: number;
  receivedAt: number | null;
  freshness: string;
  packet: Packet | null;
  cloud: { ok: boolean; checkedAt: number; latencyMs: number; httpStatus: number | null };
  history: { at: number; states: { id: string; health: string }[] }[];
};
const META = [
  {
    id: "consumer",
    name: "消费日报",
    tag: "资讯采集与日报",
    symbol: "日",
    color: "blue",
    scope: "每日上午 10:00 · 飞书推送",
  },
  {
    id: "project",
    name: "项目管理",
    tag: "进度跟踪与提醒",
    symbol: "项",
    color: "purple",
    scope: "项目进度 · 到期提醒 · 每日汇总",
  },
  {
    id: "contract",
    name: "合同审阅",
    tag: "合同解析与审阅",
    symbol: "审",
    color: "orange",
    scope: "文件接收 · 风险分析 · 审阅回执",
  },
];
const stamp = (t: number | null | undefined) =>
  t
    ? new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(t)
    : "暂无记录";
const LABEL: Record<string, string> = {
  healthy: "健康",
  limited: "运行中 · 待验证",
  attention: "需要关注",
  down: "进程离线",
  stale: "心跳过期",
  missing: "等待接入",
};
export default function Dashboard() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [tick, setTick] = useState(0);
  const [loadedAt, setLoadedAt] = useState(0);
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/agents", { cache: "no-store", redirect: "error" });
      if (!r.ok) throw new Error();
      setData(await r.json());
      setLoadedAt(Date.now());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const i = setInterval(refresh, 30000);
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(i);
      clearInterval(t);
    };
  }, [refresh]);
  const expired =
    !!data?.receivedAt && data.serverTime - data.receivedAt + Math.max(0, tick - loadedAt) > 180000;
  const state = (id: string) =>
    !data?.packet
      ? "missing"
      : expired || data.freshness === "stale"
        ? "stale"
        : (data.packet.agents.find((x) => x.id === id)?.health ?? "missing");
  const running = data?.packet && !expired ? data.packet.agents.filter((x) => x.running).length : 0;
  const attention =
    META.filter((x) => ["down", "stale", "attention"].includes(state(x.id))).length +
    (data && !data.cloud.ok ? 1 : 0);
  const localWebsite = !expired && data?.freshness === "fresh" ? data.packet?.website : null;
  const all = data?.packet?.agents;
  const pending = all?.reduce((n, a) => n + (a.pending ?? 0), 0) ?? 0;
  return (
    <div className="agentOps">
      <div className="shell">
        <aside>
          <Link className="brand" href="/" aria-label="Agent 运行中心">
            <span className="brandmark">
              <Activity size={21} />
            </span>
            <span>
              AUSPEX<span className="brandlight"> / OPS</span>
            </span>
          </Link>
          <div className="workspace">
            <span className="avatar">F</span>
            <span>
              AUSPEX 管理空间<small>ADMIN WORKSPACE</small>
            </span>
            <LockKeyhole size={13} />
          </div>
          <div className="navlabel">工作台</div>
          <a className="nav active" href="#overview">
            <Activity size={17} />
            运行总览<span>04</span>
          </a>
          <a className="nav" href="#agents">
            <Server size={17} />
            全部 Agent
          </a>
          <a className="nav" href="#about">
            <ShieldCheck size={17} />
            接入与权限
          </a>
          <a className="nav" href="/admin">
            <ArrowUpRight size={17} />
            返回管理后台
          </a>
          <div className="sidebarfoot">
            <i className="dot" />
            私有访问已启用<small>使用 AUSPEX 管理员账号验证</small>
          </div>
        </aside>
        <main>
          <header>
            <span>
              管理后台 <span className="slash">/</span> 运行总览
            </span>
            <span className="private">
              <LockKeyhole size={12} />
              仅管理员可见
            </span>
          </header>
          <section id="overview" className="pagehead">
            <div>
              <div className="eyebrow">AGENT OPERATIONS</div>
              <h1>
                每个 Agent，都有迹可循<span className="head-dot">.</span>
              </h1>
              <p>集中查看运行状态、最近任务与连接情况。</p>
            </div>
            <button onClick={refresh} disabled={busy}>
              <RefreshCw size={15} className={busy ? "spin" : ""} />
              {busy ? "正在更新" : "刷新状态"}
            </button>
          </section>
          {error && (
            <div role="alert" className="alert">
              状态更新失败。下方为上次获取的记录，不能代表当前状态；请刷新或重新登录。
            </div>
          )}
          <div className="stats">
            <div>
              <span>已纳入观察</span>
              <strong>
                04<small>个 Agent</small>
              </strong>
              <p>3 个本机服务 · 1 个在线应用</p>
            </div>
            <div>
              <span>本机进程运行中</span>
              <strong>
                {data ? String(running).padStart(2, "0") : "—"}
                <small>/ 03</small>
              </strong>
              <p>仅表示进程存在，不代表业务成功</p>
            </div>
            <div>
              <span>需要关注</span>
              <strong className={attention ? "warntext" : ""}>
                {data ? String(attention).padStart(2, "0") : "—"}
              </strong>
              <p>异常任务、离线或心跳过期</p>
            </div>
            <div>
              <span>等待 / 执行中任务</span>
              <strong>{data ? String(pending).padStart(2, "0") : "—"}</strong>
              <p>来自可读取的本机任务账本</p>
            </div>
          </div>
          <div className="heartbeat">
            <span className={"pulse " + (!data?.receivedAt || expired ? "off" : "")} />
            <div>
              <strong>
                {!data?.receivedAt
                  ? "等待 Mac 首次上报"
                  : expired
                    ? "Mac 心跳已过期"
                    : "Mac 状态采集已连接"}
              </strong>
              <span>每 60 秒上报 · 超过 3 分钟标记过期</span>
            </div>
            <span className="time">最近收到 {stamp(data?.receivedAt)}</span>
          </div>
          <section id="agents">
            <div className="sectionhead">
              <div>
                <h2>
                  Agent 状态 <span>04</span>
                </h2>
                <p>运行信号与业务结果分别展示</p>
              </div>
              <div className="filters" role="group" aria-label="筛选 Agent">
                <button
                  className={filter === "all" ? "selected" : ""}
                  onClick={() => setFilter("all")}
                >
                  全部
                </button>
                <button
                  className={filter === "local" ? "selected" : ""}
                  onClick={() => setFilter("local")}
                >
                  本机
                </button>
                <button
                  className={filter === "cloud" ? "selected" : ""}
                  onClick={() => setFilter("cloud")}
                >
                  云端
                </button>
              </div>
            </div>
            <div className="cards">
              {filter !== "cloud" &&
                META.map((meta) => {
                  const a = all?.find((x) => x.id === meta.id);
                  const s = state(meta.id);
                  return (
                    <article className="card" key={meta.id}>
                      <div className="cardtop">
                        <span className={"agenticon " + meta.color}>{meta.symbol}</span>
                        <div>
                          <h3>{meta.name}</h3>
                          <p>{meta.tag}</p>
                        </div>
                        <span className={"badge " + s}>
                          <i />
                          {LABEL[s]}
                        </span>
                      </div>
                      <p className="schedule">{meta.scope}</p>
                      <div className="metrics">
                        <div>
                          <span>进程</span>
                          <b>
                            {s === "stale"
                              ? "状态已过期"
                              : !a
                                ? "等待接入"
                                : a.running
                                  ? "运行中"
                                  : "已停止"}
                          </b>
                        </div>
                        <div>
                          <span>飞书连接</span>
                          <b>
                            {s === "stale"
                              ? "状态已过期"
                              : a?.connection === "connected"
                                ? "已连接"
                                : a?.connection === "disconnected"
                                  ? "已断开"
                                  : "尚未实时验证"}
                          </b>
                        </div>
                        <div>
                          <span>待关注任务</span>
                          <b>{a?.attention ?? "—"}</b>
                        </div>
                      </div>
                      <div className="task">
                        <Clock3 size={15} />
                        <span>
                          {meta.id === "consumer"
                            ? "最近日报送达"
                            : meta.id === "contract"
                              ? "最近队列任务完成"
                              : "最近汇总送达"}
                        </span>
                        <strong>
                          {stamp(a?.lastSuccessAt)}
                          {a?.lastSuccessDate && <small>日报日期 {a.lastSuccessDate}</small>}
                        </strong>
                      </div>
                      <div className="history" aria-label="最近采样状态">
                        {data?.history.length
                          ? data.history.map((x, i) => (
                              <i
                                key={i}
                                title={stamp(x.at)}
                                className={x.states.find((a) => a.id === meta.id)?.health}
                              />
                            ))
                          : Array.from({ length: 36 }, (_, i) => <i key={i} />)}
                      </div>
                      <div className="historylabel">
                        <span>最近 24 小时采样</span>
                        <span>每半小时保留最近一次</span>
                      </div>
                      <details>
                        <summary>
                          查看监测范围
                          <ChevronDown size={14} />
                        </summary>
                        <p>
                          {meta.id === "consumer"
                            ? "检查实时健康接口、飞书长连接、调度器心跳及日报账本。暂停的自媒体任务不计入当前告警。"
                            : meta.id === "contract"
                              ? "检查系统进程和持久化任务队列。队列完成也可能是能力说明或解析失败回执，不能等同于合同审阅质量通过。飞书连接尚无实时探针。"
                              : "检查系统进程、汇总重试账本及本机送达记录。飞书连接尚无实时探针，运行中不等于所有提醒均已送达。"}
                        </p>
                        {a && !a.dataReadable && (
                          <p className="warntext">部分本机账本无法读取，请检查采集器权限。</p>
                        )}
                        {a?.usage && (
                          <p>
                            日报 Agent 本月 {a.usage.calls} 次 API 调用 · 估算 ¥
                            {a.usage.lowerCny.toFixed(3)}–{a.usage.upperCny.toFixed(3)} ·{" "}
                            {a.usage.unpriced} 次未定价。仅统计升级后本 Agent 用量，非共享 Key
                            总账单。
                          </p>
                        )}
                      </details>
                    </article>
                  );
                })}
              {filter !== "local" && (
                <article className="card">
                  <div className="cardtop">
                    <span className="agenticon green">
                      <Cloud size={24} />
                    </span>
                    <div>
                      <h3>AUSPEX</h3>
                      <p>研究与营销分析工作台</p>
                    </div>
                    <span
                      className={
                        "badge " + (!data ? "missing" : data.cloud.ok ? "healthy" : "attention")
                      }
                    >
                      <i />
                      {!data
                        ? "等待检查"
                        : data.cloud.ok
                          ? "网站可访问"
                          : localWebsite?.ok
                            ? "本机可访问"
                            : "云端探测未通过"}
                    </span>
                  </div>
                  <p className="schedule">主站服务 · 不依赖 Mac 在线</p>
                  <div className="metrics">
                    <div>
                      <span>云端访问</span>
                      <b>
                        {data?.cloud.httpStatus
                          ? `HTTP ${data.cloud.httpStatus}`
                          : data
                            ? "探测未完成"
                            : "—"}
                      </b>
                    </div>
                    <div>
                      <span>本机访问</span>
                      <b>
                        {localWebsite?.httpStatus
                          ? `HTTP ${localWebsite.httpStatus}`
                          : localWebsite
                            ? "探测未通过"
                            : "暂无新记录"}
                      </b>
                    </div>
                    <div>
                      <span>模型调用</span>
                      <b>尚未探测</b>
                    </div>
                  </div>
                  <div className="task">
                    <Clock3 size={15} />
                    <span>最近主站接口响应</span>
                    <strong>{stamp(data?.cloud.checkedAt)}</strong>
                  </div>
                  <div className="cloudnote">
                    <ShieldCheck size={20} />
                    <p>
                      主站状态接口与云端存储已响应；Mac 独立检查官网。
                      <br />
                      不代表模型、搜索或生成结果已通过验证。
                    </p>
                  </div>
                  <a className="visit" href="https://auspex-ai.cn" target="_blank" rel="noreferrer">
                    打开 AUSPEX
                    <ArrowUpRight size={16} />
                  </a>
                </article>
              )}
            </div>
          </section>
          <section id="about" className="about">
            <div>
              <LockKeyhole size={20} />
              <h3>你的运行信息，留在授权范围内</h3>
              <p>
                仅已登录的 AUSPEX
                管理员可以查看。采集器只上传运行状态、数量和时间，不上传合同正文、群聊内容或模型 API
                Key。
              </p>
            </div>
            <div>
              <WifiOff size={20} />
              <h3>离线时也不会“假在线”</h3>
              <p>
                Mac 休眠、断网或采集器停止后，3
                分钟内心跳过期。当前版本提供状态查看，不会主动向飞书发送离线告警。
              </p>
            </div>
          </section>
          <footer>
            <span>
              AGENT / OPS <span className="slash">·</span> 运行中心
            </span>
            <span>北京时间 · 页面每 30 秒自动刷新</span>
          </footer>
        </main>
      </div>
    </div>
  );
}

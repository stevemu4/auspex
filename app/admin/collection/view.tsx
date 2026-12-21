"use client";
import type { RevertAction } from "../../../lib/collection/revert";
import { useCallback, useEffect, useState, useRef } from "react";
import Link from "next/link";
import {
  PanelsTopLeft,
  ChartColumnIncreasing,
  ArrowLeft,
  ArrowUpRight,
  Layers3,
  Radio,
  Settings2,
  CalendarDays,
  ChevronRight,
  ListChecks,
  FileSearch,
  CircleHelp,
  CalendarCheck2,
} from "lucide-react";
import { reviewGroup } from "../../../lib/collection/review-status";
import { brands, categoryNames, type Settings } from "../../../lib/collection/config";
import type { NewsItem, Run, Proposal } from "../../../lib/collection/state";
import type { Source } from "../../../lib/collection/sources";
import s from "./view.module.css";
import XhsManualPanel from "./xhs-manual-panel";
type Data = {
  execution: string;
  pagination: { page: number; pageSize: number; pages: number; total: number; view: string };
  counts: { automatic: number; waiting: number; conflict: number; imported: number };
  totalItems: number;
  spend: {
    enabled: boolean;
    error: string | null;
    version?: number;
    dailySpendCapCny?: number;
    spentNanoCny?: number;
    pricedRequests?: number;
    unpricedRequests?: number;
  };
  today: string;
  settings: Settings & { version: number };
  sources: (Source & { health?: { state: string; message?: string; lastSuccess?: string } })[];
  items: NewsItem[];
  runs: Run[];
  workerOnline: boolean;
  heartbeat?: { at: string };
  archive: { id: string; title: string; brandName: string }[];
  configured: {
    cloudDispatch: boolean;
    ds: boolean;
    mp: boolean;
    xhs: boolean;
    xhsAccounts: string[];
  };
};
const names: Record<string, string> = {
  queued: "待处理",
  review: "待核",
  imported: "已入日历",
  excluded: "已排除",
  industry: "行业资讯",
  error: "处理失败",
  running: "处理中",
  done: "完成",
  partial: "本轮结束（有异常）",
  paused: "已暂停",
  budget_reached: "今日金额上限已到",
};
const readable = (v: string) =>
  (
    ({
      MODEL_SCHEMA: "AI 返回格式不完整，将自动重新整理",
      SOURCE_BLOCKED: "来源暂时无法读取，已保留线索",
      SOURCE_REQUIRES_LOCAL_CAPTURE: "等待公司小红书采集器提供正文",
      MODEL_NOT_CONFIGURED: "AI 服务尚未配置",
      NETWORK_OR_STORAGE_ERROR: "网络或存储异常，将按额度重试",
    }) as Record<string, string>
  )[v] || (/^DS_HTTP_/.test(v) ? "AI 服务暂时不可用，请检查服务额度与授权" : v);
export default function CollectionView({
  preview = false,
  startReview = false,
}: {
  preview?: boolean;
  startReview?: boolean;
}) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [query, setQuery] = useState({ tab: startReview ? "conflict" : "automatic", page: 1 });
  const [section, setSection] = useState(startReview ? "materials" : "overview");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const param = new URLSearchParams(window.location.search).get("section");
      if (param && ["overview", "materials", "sources", "settings"].includes(param)) {
        setSection(param);
        if (param === "materials") setQuery({ tab: "conflict", page: 1 });
        else if (param === "sources") setQuery({ tab: "sources", page: 1 });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const selectSection = (id: "overview" | "materials" | "sources" | "settings") => {
    setSection(id);
    const url = new URL(window.location.href);
    if (id === "overview") url.searchParams.delete("section");
    else url.searchParams.set("section", id);
    window.history.replaceState(null, "", url.pathname + url.search);
    if (id === "materials") setQuery({ tab: "conflict", page: 1 });
    else if (id === "sources") setQuery({ tab: "sources", page: 1 });
    else if (id === "overview" && tab === "sources") setQuery({ tab: "automatic", page: 1 });
  };
  const tab = query.tab,
    sequence = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    setLoading(true);
    try {
      const r = await fetch(
        "/api/admin/collection?" +
          new URLSearchParams({ view: query.tab, page: String(query.page) }),
        { cache: "no-store" },
      );
      const j = await r.json();
      if (!r.ok) throw Error(j.error || "无法读取");
      if (request === sequence.current) {
        setData(j);
        setError("");
      }
    } catch (e) {
      if (request === sequence.current) setError((e as Error).message);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, [query]);
  const latestLoad = useRef(load);
  const invalidate = useCallback(() => {
    sequence.current++;
  }, []);
  useEffect(() => {
    latestLoad.current = load;
    const initial = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(initial);
      invalidate();
    };
  }, [load, invalidate]);
  const act = async (body: unknown) => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/admin/collection", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        j = await r.json();
      if (!r.ok) throw Error(j.error || "操作未完成");
      await latestLoad.current();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!data)
    return (
      <main className={s.page}>
        <h1>自动采集</h1>
        <p role="status">{error || "正在读取采集状态…"}</p>
      </main>
    );
  const rows = data.pagination.view === tab ? data.items : [];
  const run = data.runs[0];
  return (
    <main className={s.page}>
      <div className={s.board}>
        <nav className={s.rail} aria-label="采集工作区">
          {(
            [
              ["overview", "总览", PanelsTopLeft],
              ["materials", "材料", Layers3],
              ["sources", "信源", Radio],
              ["settings", "设置", Settings2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              title={label}
              aria-current={section === id ? "page" : undefined}
              onClick={() => selectSection(id)}
            >
              <Icon size={22} strokeWidth={1.6} />
              <span>{label}</span>
            </button>
          ))}
          <Link href="/admin" title="管理后台">
            <ChartColumnIncreasing size={21} />
            <span>后台</span>
          </Link>
          <Link href="/calendar" title="活动日历">
            <CalendarDays size={21} />
            <span>日历</span>
          </Link>
        </nav>
        <div className={s.boardBody}>
          <header className={s.boardHeader}>
            <h1>
              <span>AUSPEX</span>
              <ChevronRight size={14} />
              采集工作台
            </h1>
            {preview && <small className={s.previewLabel}>交互预览 · 示例数据</small>}
            <span className={s.scheduleState} data-on={data.settings.enabled}>
              <i />
              {data.settings.enabled ? "新闻采集已开启" : "新闻采集已暂停"}
            </span>
          </header>
          {section === "overview" && (
            <XhsManualPanel>
              <section className={s.queueBox}>
                <header className={s.queueHead}>
                  <h3>材料审核</h3>
                  <span>当前队列</span>
                </header>
                <button
                  className={s.priority}
                  onClick={() => {
                    setSection("materials");
                    setQuery({ tab: "conflict", page: 1 });
                  }}
                >
                  <span className={s.priorityIcon}>
                    <CircleHelp size={24} />
                  </span>
                  <span className={s.priorityTitle}>
                    <strong>需你判断</strong>
                    <small>查看分歧与来源证据</small>
                  </span>
                  <b>{data.counts.conflict}</b>
                  <ArrowUpRight size={19} />
                </button>
                {(
                  [
                    ["automatic", "AI 处理队列", ListChecks],
                    ["waiting", "待补证", FileSearch],
                    ["imported", "已入日历", CalendarCheck2],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    onClick={() => {
                      setSection("materials");
                      setQuery({ tab: id, page: 1 });
                    }}
                  >
                    <Icon size={19} strokeWidth={1.55} />
                    <span>{label}</span>
                    <b>{data.counts[id]}</b>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </section>
            </XhsManualPanel>
          )}
          {section === "settings" && (
            <section className={s.subPane}>
              <h2>运行与设置</h2>
              <section className={s.overview}>
                <div>
                  <span>每日采集</span>
                  <strong>{data.settings.enabled ? "已开启" : "已暂停"}</strong>
                  <small>
                    北京时间 {String(data.settings.hour).padStart(2, "0")}:
                    {String(data.settings.minute).padStart(2, "0")}
                  </small>
                </div>
                <div>
                  <span>云端采集</span>
                  <strong>{data.execution}</strong>
                  <small>{run ? "最近任务 " + run.date : "等待每日计划触发"}</small>
                </div>
                <div>
                  <span>AI 自动处理</span>
                  <strong>{data.counts.automatic}</strong>
                  <small>
                    待补证 {data.counts.waiting} · 需你判断 {data.counts.conflict}
                  </small>
                </div>
                <div>
                  <span>已归入日历</span>
                  <strong>{data.counts.imported}</strong>
                  <small>图片仍显示机器初筛状态</small>
                </div>
              </section>
              <div className={s.toolbar}>
                <button
                  disabled={busy}
                  onClick={() =>
                    act({
                      action: "settings",
                      settings: { ...data.settings, enabled: !data.settings.enabled },
                      version: data.settings.version,
                    })
                  }
                >
                  {data.settings.enabled ? "暂停每日采集" : "开启每日采集"}
                </button>
                <button
                  disabled={
                    busy || !data.settings.enabled || data.runs.some((r) => r.date === data.today)
                  }
                  onClick={() => act({ action: "start" })}
                >
                  开始今日采集
                </button>
                <button disabled={busy} onClick={() => load()}>
                  刷新状态
                </button>
                <button
                  disabled={busy || !data.settings.enabled}
                  onClick={() => act({ action: "step" })}
                >
                  立即推进一步
                </button>
                <span>
                  {data.configured.cloudDispatch
                    ? "手动任务每批最长14分钟，可关闭页面；批次结束后可继续。"
                    : "手动云端批次尚未接通；开始/继续会立即执行一步，其余由计划批次推进。"}{" "}
                  页面不自动读取资料；点击刷新查看进度。AI 使用现有 DS
                  API；补证检索按品牌轮换，信息不足保留至后续处理。
                </span>
              </div>
              {error && (
                <p role="alert" className={s.error}>
                  {error}
                </p>
              )}
              <section className={s.run}>
                <strong>
                  {data.spend.error
                    ? "今日计量暂不可读"
                    : `今日预估 ¥${((data.spend.spentNanoCny || 0) / 1e9).toFixed(4)} / ¥${data.spend.dailySpendCapCny}（计价 ${data.spend.pricedRequests} 次，未计价 ${data.spend.unpricedRequests} 次）`}
                </strong>
                <p>
                  {data.spend.enabled
                    ? "全站 DeepSeek 调用共用此金额上限；未知费用含保守占位金额。"
                    : "金额总闸尚未启用，采集仍使用现有次数上限。"}
                </p>
                {!data.spend.error && (
                  <BudgetForm
                    key={data.spend.version}
                    cap={data.spend.dailySpendCapCny!}
                    busy={busy}
                    save={(dailySpendCapCny) =>
                      act({
                        action: "spend-settings",
                        dailySpendCapCny,
                        version: data.spend.version,
                      })
                    }
                  />
                )}
              </section>
              {run && (
                <section className={s.run}>
                  <div>
                    <strong>
                      {run.date} · {data.execution}
                    </strong>
                    <span>
                      {data.spend.enabled
                        ? `检索 ${run.searches} · 分析 ${run.analyses} · 图片 ${run.images}`
                        : `检索 ${run.searches}/${run.settings.maxSearches} · 分析 ${run.analyses}/${run.settings.maxAnalyses} · 图片 ${run.images}/${run.settings.maxImages}`}
                    </span>
                  </div>
                  <p>{run.message}</p>
                  {run.status === "partial" && (
                    <p>
                      异常次数为本轮累计记录，修复后仍保留。未处理线索按每日额度继续；缺少证据的活动不会自动入库。
                    </p>
                  )}
                  {run.status !== "done" && (
                    <button disabled={busy} onClick={() => act({ action: "resume", id: run.id })}>
                      继续未完成任务（沿用当天额度）
                    </button>
                  )}
                </section>
              )}
              <details className={s.settings}>
                <summary>采集设置与运行记录</summary>
                <SettingsForm
                  settings={data.settings}
                  spendEnabled={data.spend.enabled}
                  busy={busy}
                  save={(settings) =>
                    act({ action: "settings", settings, version: data.settings.version })
                  }
                />
                <p>
                  每日任务按北京时间创建，重复触发不会重复入库。新闻采集由独立调度服务触发；小红书由公司服务器使用已登录的专用浏览器巡检。
                </p>
                <ul>
                  {data.runs.map((r) => (
                    <li key={r.id}>
                      {r.date} · {names[r.status]} · 累计 {r.failures} 次异常记录
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          )}
          {(section === "materials" || section === "sources") && (
            <section className={s.subPane}>
              <h2>{section === "sources" ? "信源配置" : "采集材料"}</h2>
              {section === "materials" && (
                <nav className={s.tabs} aria-label="采集视图">
                  {[
                    ["conflict", "需你判断"],
                    ["automatic", "AI 处理队列"],
                    ["waiting", "待补证"],
                    ["imported", "已入日历"],
                    ["industry", "行业资讯"],
                    ["all", "全部线索"],
                  ].map(([id, name]) => (
                    <button
                      key={id}
                      aria-pressed={tab === id}
                      disabled={busy}
                      onClick={() => setQuery({ tab: id, page: 1 })}
                    >
                      {name} {id in data.counts && <b>{data.counts[id as keyof Data["counts"]]}</b>}
                    </button>
                  ))}
                </nav>
              )}
              {section === "sources" ? (
                <section className={s.sources}>
                  <h2>信源覆盖</h2>
                  <p>
                    新闻检索是发现线索；小红书由公司采集器投递；公众号需要 Key 和账号原始
                    ID。未接通的渠道不计为成功。
                  </p>
                  {data.sources.map((source) => (
                    <SourceRow
                      key={source.id}
                      source={source}
                      configured={data.configured}
                      busy={busy}
                      save={(source) => act({ action: "source", source })}
                    />
                  ))}
                </section>
              ) : (
                <section aria-label="新闻线索" className={s.items}>
                  <p>
                    当前分类 {data.pagination.total} 条 · 全部线索 {data.totalItems} 条
                    {data.pagination.pages > 1 && (
                      <>
                        {" "}
                        · 第 {data.pagination.page} / {data.pagination.pages} 页
                      </>
                    )}
                  </p>
                  {data.pagination.pages > 1 && (
                    <nav aria-label="线索分页">
                      <button
                        disabled={busy || loading || data.pagination.page <= 1}
                        onClick={() => setQuery((q) => ({ ...q, page: data.pagination.page - 1 }))}
                      >
                        上一页
                      </button>
                      <button
                        disabled={busy || loading || data.pagination.page >= data.pagination.pages}
                        onClick={() => setQuery((q) => ({ ...q, page: data.pagination.page + 1 }))}
                      >
                        下一页
                      </button>
                    </nav>
                  )}
                  {loading && <p role="status">正在读取这一页…</p>}
                  {!loading && !rows.length && (
                    <div className={s.empty}>
                      <h2>这里暂时没有{tab === "conflict" ? "待判断材料" : "记录"}</h2>
                      <p>采集成功后，原文、活动阶段与处理理由会显示在这里。</p>
                    </div>
                  )}
                  <ReviewDesk
                    key={tab}
                    rows={rows}
                    archive={data.archive}
                    busy={busy || loading}
                    act={act}
                  />
                </section>
              )}
            </section>
          )}
          {error && section !== "settings" && (
            <p role="alert" className={s.error}>
              {error}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
function ReviewDesk({
  rows,
  archive,
  busy,
  act,
}: {
  rows: NewsItem[];
  archive: Data["archive"];
  busy: boolean;
  act: (body: unknown) => Promise<boolean>;
}) {
  const [picked, setPicked] = useState("");
  const [mobile, setMobile] = useState(false);
  const [receipt, setReceipt] = useState("");
  const current = rows.find((item) => item.id === picked) ?? rows[0];
  const index = rows.indexOf(current);
  const currentId = current?.id;
  const detail = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = () => {
    setMobile(false);
    list.current
      ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!mobile || !currentId || !window.matchMedia("(max-width: 760px)").matches) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    detail.current?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if (event.key === "Tab" && detail.current) {
        const nodes = [
          ...detail.current.querySelectorAll<HTMLElement>(
            "button:not([disabled]),a[href],input,select,textarea,summary",
          ),
        ].filter((el) => el.getClientRects().length);
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === detail.current)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", keys);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", keys);
    };
  }, [mobile, currentId]);
  const decide = async (body: unknown) => {
    const next = rows[index + 1] ?? rows[index - 1];
    const ok = await act(body);
    if (ok && ["approve", "reject", "retry"].includes((body as { action: string }).action)) {
      setReceipt("已处理「" + current.title + "」");
      setPicked(next?.id ?? "");
      if (!next) setMobile(false);
      detail.current?.scrollTo(0, 0);
    }
    return ok;
  };
  return (
    <>
      <p className={s.receipt} role="status">
        {receipt}
      </p>
      {current && (
        <div className={s.reviewDesk}>
          <div className={s.reviewList} ref={list} aria-label="材料列表">
            {rows.map((item) => (
              <button
                key={item.id}
                disabled={busy}
                aria-pressed={current.id === item.id}
                onClick={() => {
                  setPicked(item.id);
                  setMobile(true);
                  setReceipt("");
                  detail.current?.scrollTo(0, 0);
                }}
              >
                <span>
                  {brands.find((b) => b.id === item.brand)?.name || item.brand}{" "}
                  <i>{item.sourceName}</i>
                </span>
                <strong>{item.title}</strong>
                <small>{readable(item.reason)}</small>
                {item.verification?.nextAt && item.status === "review" && (
                  <em>
                    自动复查 ·{" "}
                    {new Date(item.verification.nextAt).toLocaleDateString("zh-CN", {
                      timeZone: "Asia/Shanghai",
                      month: "numeric",
                      day: "numeric",
                    })}
                  </em>
                )}
              </button>
            ))}
          </div>
          <div className={s.reviewDetail} ref={detail} tabIndex={-1} data-open={mobile}>
            <div className={s.detailTop}>
              <button onClick={close} className={s.returnList}>
                <ArrowLeft size={16} /> 返回列表
              </button>
              <span>材料详情</span>
              <small>
                {index + 1} / {rows.length}
              </small>
            </div>
            <NewsRow
              key={current.id + "-" + current.version}
              item={current}
              archive={archive}
              busy={busy}
              act={decide}
            />
          </div>
        </div>
      )}
    </>
  );
}
function BudgetForm({
  cap,
  busy,
  save,
}: {
  cap: number;
  busy: boolean;
  save: (n: number) => Promise<boolean>;
}) {
  const [value, setValue] = useState(cap);
  return (
    <form
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        void save(value);
      }}
    >
      <label>
        全站每日 DeepSeek 金额上限（元）
        <input
          type="number"
          min="1"
          max="50"
          step="0.01"
          required
          value={value}
          onChange={(e) => setValue(Number(e.target.value))}
        />
      </label>
      <button disabled={busy}>保存金额上限</button>
    </form>
  );
}
function SettingsForm({
  settings,
  spendEnabled,
  busy,
  save,
}: {
  settings: Settings;
  spendEnabled: boolean;
  busy: boolean;
  save: (s: Settings) => Promise<boolean>;
}) {
  const [v, setV] = useState(settings);
  const numericFields = spendEnabled
    ? ([["lookbackDays", "回看天数", 1, 30]] as const)
    : ([
        ["lookbackDays", "回看天数", 1, 30],
        ["maxSearches", "旧模式检索上限", 1, 26],
        ["maxAnalyses", "旧模式分析上限", 1, 80],
        ["maxImages", "旧模式图片上限", 0, 80],
      ] as const);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(v);
      }}
      className={s.form}
    >
      <p>
        每日计划时间：北京时间 {String(v.hour).padStart(2, "0")}:{String(v.minute).padStart(2, "0")}{" "}
        （由后台调度服务固定触发）
      </p>
      {numericFields.map(([key, label, min, max]) => (
        <label key={key}>
          {label}（{min}–{max}）
          <input
            type="number"
            min={min}
            max={max}
            value={v[key]}
            onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })}
          />
        </label>
      ))}
      <label>
        <input
          type="checkbox"
          checked={v.autoImport}
          onChange={(e) => setV({ ...v, autoImport: e.target.checked })}
        />
        原文核对通过后自动归入
      </label>
      <button disabled={busy}>保存设置</button>
    </form>
  );
}
function SourceRow({
  source,
  configured,
  busy,
  save,
}: {
  source: Data["sources"][number];
  configured: Data["configured"];
  busy: boolean;
  save: (s: Source) => Promise<boolean>;
}) {
  const [ghid, setGhid] = useState(source.ghid || ""),
    [profileId, setProfileId] = useState(source.profileId || "");
  const dirty = ghid !== (source.ghid || "") || profileId !== (source.profileId || "");
  const status =
    source.kind === "external"
      ? source.enabled || configured.xhsAccounts.includes(source.brand)
        ? "已配置 · 等待采集器投递"
        : source.profileId
          ? "主页已登记 · 待核/未启用"
          : "缺少品牌主页 ID"
      : source.kind === "mp_account" && !configured.mp
        ? "缺少公众号 API Key"
        : !source.enabled
          ? "已停用"
          : source.health?.state === "ok"
            ? "已抓取"
            : source.health?.message || "尚未运行";
  return (
    <div className={s.source}>
      <div>
        <strong>{source.name}</strong>
        <small>
          {source.kind === "search"
            ? "DS 新闻检索"
            : source.kind === "mp_account"
              ? "公众号"
              : source.kind === "rss"
                ? "订阅源"
                : "外部采集"}
        </small>
      </div>
      <span>{status}</span>
      {source.kind === "mp_account" && (
        <label>
          公众号原始 ID
          <input placeholder="gh_…" value={ghid} onChange={(e) => setGhid(e.target.value)} />
        </label>
      )}
      {source.kind === "external" && (
        <label>
          品牌主页 ID
          <input
            placeholder="24 位主页 ID"
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
          />
        </label>
      )}
      {["mp_account", "rss", "external"].includes(source.kind) && (
        <div style={{ display: "flex", gap: 6 }}>
          {dirty && source.enabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ ...source, ghid, profileId, enabled: true })}
            >
              保存配置
            </button>
          )}
          <button
            type="button"
            disabled={busy || (!source.enabled && source.kind === "mp_account" && !configured.mp)}
            onClick={() => void save({ ...source, ghid, profileId, enabled: !source.enabled })}
          >
            {source.enabled ? "停用" : "配置并启用"}
          </button>
        </div>
      )}
    </div>
  );
}
function NewsRow({
  item,
  archive,
  busy,
  act,
}: {
  item: NewsItem;
  archive: Data["archive"];
  busy: boolean;
  act: (b: unknown) => Promise<boolean>;
}) {
  const [p, setP] = useState<Proposal | undefined>(item.proposal),
    [target, setTarget] = useState(""),
    [rejectReason, setRejectReason] = useState(""),
    [imageReasons, setImageReasons] = useState<Record<string, string>>({}),
    [revertPlan, setRevertPlan] = useState<RevertAction[] | null>(null),
    [revertBusy, setRevertBusy] = useState(false),
    [revertError, setRevertError] = useState("");
  async function previewRevert() {
    setRevertBusy(true);
    setRevertError("");
    try {
      const r = await fetch("/api/admin/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revert-plan", itemId: item.id }),
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || "无法生成回退预览");
      if (!Array.isArray(j)) throw Error("回退预览格式无效");
      setRevertPlan(j);
    } catch (e) {
      setRevertError(e instanceof Error ? e.message : "无法生成回退预览");
    } finally {
      setRevertBusy(false);
    }
  }
  const first = p?.events.findIndex((e) => e.kind !== "报道") ?? -1;
  return (
    <article className={s.item}>
      <div className={s.itemMeta}>
        <span>{brands.find((b) => b.id === item.brand)?.name || item.brand}</span>
        <span>
          {(
            { automatic: "AI 处理中", waiting: "待补证", conflict: "需你判断" } as Record<
              string,
              string
            >
          )[reviewGroup(item)] || names[item.status]}{" "}
          · {p ? categoryNames[p.category] : ""}
        </span>
        <span>
          {item.publishedAt
            ? "发布 " +
              new Date(item.publishedAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })
            : "发布时间待核"}
        </span>
      </div>
      <h2>{item.activityParentId ? item.proposal?.title : item.title}</h2>
      <div className={s.finding}>
        <strong>{reviewGroup(item) === "conflict" ? "判断依据" : "处理说明"}</strong>
        <p>{readable(item.reason)}</p>
      </div>
      {item.body && (
        <div className={s.excerpt}>
          <h3>原文摘录</h3>
          <blockquote>
            {item.body.slice(0, 250)}
            {item.body.length > 250 ? "…" : ""}
          </blockquote>
        </div>
      )}
      {item.verification?.nextAt && item.status === "review" && (
        <p>
          下次自动复核：
          {new Date(item.verification.nextAt).toLocaleDateString("zh-CN", {
            timeZone: "Asia/Shanghai",
          })}{" "}
          · 沿用每日额度
        </p>
      )}
      {item.verification?.result && (
        <details>
          <summary>查看 AI 复核依据</summary>
          <p>{item.verification.result.reason}</p>
          {item.verification.result.activities.map((a, i) => (
            <div key={i}>
              <strong>{a.proposal.title}</strong>
              {a.eventProofs.map((p, j) => (
                <blockquote key={j}>
                  {p.quote}
                  {p.yearFromPublication ? "（年份结合原网页发布日期）" : ""}
                </blockquote>
              ))}
              <p>{a.relationReason}</p>
            </div>
          ))}
          {item.verification.result.conflictQuotes?.map((q, i) => (
            <blockquote key={i}>{q}</blockquote>
          ))}
        </details>
      )}
      <div className={s.itemLinks}>
        <a href={item.url} target="_blank" rel="noreferrer">
          来源原文 ↗
        </a>
        {item.caseId && (
          <Link
            href={
              "/calendar?case=" +
              item.caseId +
              "&month=" +
              (p?.events.find((e) => e.date)?.date?.slice(0, 7) || item.capturedAt.slice(0, 7))
            }
          >
            查看日历活动 ↗
          </Link>
        )}
        <span>
          {item.images.length} 张来源图片 ·{" "}
          {item.imageResults?.filter((i) => i.status === "attached").length || 0} 张归档
        </span>
      </div>
      <details>
        <summary>阅读原文与整理结果</summary>
        <div className={s.body}>{item.body}</div>
        {p && (
          <dl>
            {(["theme", "product", "mechanic", "packaging", "merch", "scope"] as const).map(
              (k, i) => (
                <div key={k}>
                  <dt>{["核心主题", "产品", "机制", "包材", "周边", "范围"][i]}</dt>
                  <dd>{p[k] || "未知"}</dd>
                </div>
              ),
            )}
          </dl>
        )}
        {item.imageResults?.map((im, i) => (
          <div key={i}>
            <p>
              <a href={im.url} target="_blank" rel="noreferrer">
                查看图片 {i + 1} ↗
              </a>{" "}
              · {im.status} · {im.reason}
            </p>
            {item.status === "imported" && ["review", "rejected"].includes(im.status) && (
              <div className={s.form}>
                <label>
                  图片复核依据
                  <input
                    value={imageReasons[im.url] || ""}
                    onChange={(e) =>
                      setImageReasons((prev) => ({ ...prev, [im.url]: e.target.value }))
                    }
                    placeholder="请先查看原图，再填写依据"
                  />
                </label>
                <button
                  disabled={busy || !(imageReasons[im.url] || "").trim()}
                  onClick={() =>
                    act({
                      action: "image",
                      id: item.id,
                      version: item.version,
                      index: item.images.indexOf(im.url),
                      decision: "approve",
                      reason: imageReasons[im.url] || "",
                    })
                  }
                >
                  确认属于本活动
                </button>
                <button
                  disabled={busy || !(imageReasons[im.url] || "").trim()}
                  onClick={() =>
                    act({
                      action: "image",
                      id: item.id,
                      version: item.version,
                      index: item.images.indexOf(im.url),
                      decision: "reject",
                      reason: imageReasons[im.url] || "",
                    })
                  }
                >
                  排除图片
                </button>
              </div>
            )}
          </div>
        ))}
      </details>
      {p === item.proposal &&
        !target &&
        item.proposal?.calendar &&
        item.proposal.events.some((e) => e.kind !== "报道") &&
        !["business", "regulation", "insight"].includes(item.proposal.category) &&
        ["review", "error", "queued", "industry"].includes(item.status) && (
          <div className={s.proposed}>
            <small>拟归入日历</small>
            <p>
              {item.proposal.events
                .filter((e) => e.kind !== "报道")
                .map((e) => [e.date || e.month || "日期待核", e.label].join(" · "))
                .join("；")}
            </p>
            <button
              className={s.confirmNext}
              disabled={busy}
              onClick={() =>
                act({
                  action: "approve",
                  id: item.id,
                  version: item.version,
                  proposal: item.proposal,
                })
              }
            >
              按当前方案归入日历
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      {["review", "error", "queued", "industry"].includes(item.status) && (
        <details>
          <summary>编辑活动信息与其他处理方式</summary>
          {!p && (
            <button
              onClick={() =>
                setP({
                  brand: item.brand,
                  title: item.title,
                  theme: "",
                  category: "campaigns",
                  calendar: true,
                  product: "",
                  mechanic: "",
                  packaging: "",
                  merch: "",
                  scope: "",
                  ip: "",
                  quotes: { title: "", date: "", detail: "" },
                  events: [{ kind: "官宣", label: "活动阶段", status: "unverified", note: "" }],
                  reason: "管理员依据来源整理",
                })
              }
            >
              手动整理
            </button>
          )}
          {p && (
            <div className={s.form}>
              <label>
                <input
                  type="checkbox"
                  checked={p.calendar}
                  onChange={(e) => setP({ ...p, calendar: e.target.checked })}
                />
                这是应归入日历的活动
              </label>
              <label>
                内容分类
                <select
                  value={p.category}
                  onChange={(e) => setP({ ...p, category: e.target.value })}
                >
                  {Object.entries(categoryNames).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                活动名称
                <input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} />
              </label>
              <label>
                核心主题
                <input value={p.theme} onChange={(e) => setP({ ...p, theme: e.target.value })} />
              </label>
              {(["product", "mechanic", "packaging", "merch", "scope"] as const).map((k, i) => (
                <label key={k}>
                  {["产品", "机制", "包材", "周边", "范围"][i]}
                  <input value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} />
                </label>
              ))}
              {p.events.map((ev, i) => (
                <fieldset key={i}>
                  <legend>
                    {ev.kind} · {ev.label}
                  </legend>
                  <label>
                    阶段名称
                    <input
                      value={ev.label}
                      onChange={(e) =>
                        setP({
                          ...p,
                          events: p.events.map((v, n) =>
                            n === i ? { ...v, label: e.target.value } : v,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    阶段类型
                    <select
                      value={ev.kind}
                      onChange={(e) =>
                        setP({
                          ...p,
                          events: p.events.map((v, n) =>
                            n === i ? { ...v, kind: e.target.value as typeof ev.kind } : v,
                          ),
                        })
                      }
                    >
                      {[
                        "预热",
                        "官宣",
                        "上新",
                        "权益",
                        "第二波",
                        "线下",
                        "互动",
                        "履约",
                        "传播",
                        "报道",
                      ].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    日期
                    <input
                      type="date"
                      value={ev.date || ""}
                      onChange={(e) =>
                        setP({
                          ...p,
                          events: p.events.map((v, n) =>
                            n === i ? { ...v, date: e.target.value, month: undefined } : v,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    结束日期
                    <input
                      type="date"
                      value={ev.end || ""}
                      onChange={(e) =>
                        setP({
                          ...p,
                          events: p.events.map((v, n) =>
                            n === i ? { ...v, end: e.target.value || undefined } : v,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    证据状态
                    <select
                      value={ev.status}
                      onChange={(e) =>
                        setP({
                          ...p,
                          events: p.events.map((v, n) =>
                            n === i
                              ? {
                                  ...v,
                                  status: e.target.value as "recorded" | "planned" | "unverified",
                                }
                              : v,
                          ),
                        })
                      }
                    >
                      <option value="recorded">来源记载</option>
                      <option value="planned">仅预告</option>
                      <option value="unverified">待核</option>
                    </select>
                  </label>
                  <label>
                    阶段说明
                    <input
                      value={ev.note}
                      onChange={(e) =>
                        setP({
                          ...p,
                          events: p.events.map((v, n) =>
                            n === i ? { ...v, note: e.target.value } : v,
                          ),
                        })
                      }
                    />
                  </label>
                  <button
                    onClick={() => setP({ ...p, events: p.events.filter((_, n) => n !== i) })}
                  >
                    移除阶段
                  </button>
                </fieldset>
              ))}
              <button
                onClick={() =>
                  setP({
                    ...p,
                    events: [
                      ...p.events,
                      { kind: "官宣", label: "活动阶段", status: "unverified", note: "" },
                    ],
                  })
                }
              >
                增加阶段
              </button>
              {first < 0 && <p>还没有活动阶段，请先补充原文后重新分析。</p>}
              <label>
                归入位置
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">新建独立活动</option>
                  {archive
                    .filter((c) =>
                      c.brandName.includes(brands.find((b) => b.id === item.brand)?.name || "__"),
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                </select>
              </label>
              <button
                disabled={
                  busy ||
                  first < 0 ||
                  !p.calendar ||
                  ["business", "regulation", "insight"].includes(p.category)
                }
                onClick={() =>
                  act({
                    action: "approve",
                    id: item.id,
                    version: item.version,
                    proposal: p,
                    targetId: target,
                  })
                }
              >
                确认并归入日历
              </button>
            </div>
          )}
          <div className={s.form}>
            <label>
              排除理由
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="例如：旧批次、与品牌无关"
              />
            </label>
            <button
              disabled={busy || !rejectReason.trim()}
              onClick={() =>
                act({ action: "reject", id: item.id, version: item.version, reason: rejectReason })
              }
            >
              排除这条线索
            </button>
            <button
              disabled={busy}
              onClick={() => act({ action: "retry", id: item.id, version: item.version })}
            >
              重新分析
            </button>
          </div>
        </details>
      )}
      {item.status === "imported" && (
        <details>
          <summary>回退本次入库写入</summary>
          <div className={s.form}>
            {!revertPlan ? (
              <button
                type="button"
                disabled={busy || revertBusy}
                onClick={() => void previewRevert()}
              >
                {revertBusy ? "正在核算影响…" : "查看回退影响"}
              </button>
            ) : (
              <>
                {!revertPlan.length && <p role="status">此线索没有可回退的自动写入记录。</p>}
                {revertPlan.map((plan) => (
                  <div key={plan.requestId}>
                    <p>
                      {plan.caseId} · {plan.reason}
                    </p>
                    {plan.action === "remove" && (
                      <>
                        <p>
                          撤回 {plan.removeEvidenceIds.length} 条证据、{plan.removeEventIds.length}{" "}
                          个阶段，恢复 {plan.restoreEvents.length} 个阶段，重开{" "}
                          {plan.reopenPendingIds.length} 项待核事项。
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await act({
                              action: "revert",
                              requestId: plan.requestId,
                              baseVersion: plan.baseVersion,
                            });
                            setRevertPlan(null);
                          }}
                        >
                          确认回退这次写入
                        </button>
                      </>
                    )}
                  </div>
                ))}
                <button type="button" disabled={busy} onClick={() => setRevertPlan(null)}>
                  关闭预览
                </button>
              </>
            )}
            {revertError && (
              <p role="alert" className={s.error}>
                {revertError}
              </p>
            )}
          </div>
        </details>
      )}
    </article>
  );
}

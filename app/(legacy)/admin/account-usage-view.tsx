"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AdminRow } from "./admin-dashboard";
import type {
  AccountUsageEvent,
  AccountUsageReport,
  AccountUsageTotals,
} from "../../../shared/account-usage";
import { AdminIcon } from "./admin-tabs";
import s from "./admin.module.css";

export type AccountUsagePreview = AccountUsageReport & {
  eventsByAccount: Record<string, AccountUsageEvent[]>;
};

const number = (n: number) => n.toLocaleString("zh-CN");
const compact = (n: number) => {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return n.toLocaleString("zh-CN");
};
const yuan = (nano: number, digits = 2) =>
  "¥" +
  (nano / 1e9).toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

function cost(min: number | null, max: number | null, digits = 2) {
  if (min === null || max === null) return "—";
  const a = yuan(min, digits);
  const b = yuan(max, digits);
  return a === b ? a : `${a} – ${b}`;
}

function totalCost(u: AccountUsageTotals | undefined) {
  return !u || (u.requests > 0 && !u.priced) ? "—" : cost(u.minNanoCny, u.maxNanoCny);
}

const date = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const operations: Record<string, string> = {
  studio: "历史创作用量",
  research: "公开研究",
  "calendar-insights": "日历问 AI",
  extract: "材料提取",
  reverse: "案例反推",
  brief: "分析方案",
  collection: "自动采集",
};
const outcomes: Record<string, string> = {
  ok: "已返回",
  http_error: "接口异常",
  aborted: "请求中断",
  invalid_response: "响应异常",
  in_flight: "结果待确认",
};

export function AccountUsageView({
  rows,
  limit,
  previewData,
}: {
  rows: AdminRow[];
  limit: number;
  previewData?: AccountUsagePreview;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [target, setTarget] = useState<{ row: AdminRow; action: string } | null>(null);
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [demoStates, setDemoStates] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const close = () => setMenuId(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  const visibleRows = rows
    .map((row) => ({ ...row, disabled: demoStates[row.id] ?? row.disabled }))
    .filter(
      (row) =>
        row.email.toLowerCase().includes(search.trim().toLowerCase()) &&
        (filter === "all" || Boolean(row.disabled) === (filter === "disabled")),
    );

  const labels: Record<string, string> = { suspend: "停用", enable: "恢复", revoke: "强制退出" };

  async function applyAction(event: React.FormEvent) {
    event.preventDefault();
    if (!target || saving) return;
    setSaving(true);
    setNotice("");
    try {
      if (previewData) {
        if (target.action !== "revoke") {
          setDemoStates((prev) => ({ ...prev, [target.row.id]: target.action === "suspend" }));
        }
      } else {
        const response = await fetch("/api/admin/account-security", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: target.row.email,
            currentPassword: password,
            expectedVersion: target.row.version ?? 0,
            action: target.action,
          }),
        });
        if (!response.ok) throw Error((await response.json()).error || "更新失败");
        router.refresh();
      }
      setNotice(target.row.email + " 已" + labels[target.action]);
      setTarget(null);
      setPassword("");
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const [days, setDays] = useState(7);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const query = `days=${days}&page=${page}${accountId ? "&accountId=" + encodeURIComponent(accountId) : ""}`;
  const key = query + ":" + version;
  const [result, setResult] = useState<{
    key: string;
    data?: AccountUsageReport;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (previewData) return;
    const controller = new AbortController();
    fetch("/api/admin/account-usage?" + query, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw Error(data.error || "用量读取失败");
        return data as AccountUsageReport;
      })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ key, error: error instanceof Error ? error.message : "用量读取失败" });
        }
      });
    return () => controller.abort();
  }, [query, key, previewData]);

  const current = result?.key === key ? result : null;
  const data = previewData
    ? {
        ...previewData,
        days,
        accountId,
        page,
        events: accountId
          ? (previewData.eventsByAccount[accountId] || []).slice((page - 1) * 50, page * 50)
          : [],
        hasNext: accountId
          ? (previewData.eventsByAccount[accountId] || []).length > page * 50
          : false,
      }
    : current?.data;

  const error = current?.error;
  const busy = !data && !error;
  const selected = rows.find((row) => row.id === accountId);
  const usage = accountId ? data?.accounts[accountId] : undefined;

  const totalSpend = data
    ? Math.max(
        1,
        rows.reduce((acc, r) => acc + (data.accounts[r.id]?.maxNanoCny || 0), 0),
      )
    : 1;

  function selectAccount(id: string | null) {
    setPage(1);
    setAccountId(id);
  }

  const period = (
    <div className={s.segment} aria-label="账号用量统计范围">
      {[1, 7, 30, 90].map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={days === n}
          onClick={() => {
            setDays(n);
            setPage(1);
          }}
        >
          {n === 1 ? "今日" : `近 ${n} 天`}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <section className={s.tablePanel} id="accounts" aria-busy={busy}>
        <header className={s.accountUsageHeader}>
          <div>
            <p className={s.eyebrow}>ACCOUNT USAGE</p>
            <h2>{selected ? "账号用量明细" : "注册账号"}</h2>
            {selected && <p className={s.selectedAccount}>{selected.email}</p>}
          </div>
          <div className={s.accountUsageActions}>
            {selected ? (
              <button
                type="button"
                className={s.secondaryAction}
                onClick={() => selectAccount(null)}
              >
                ← 返回账号列表
              </button>
            ) : (
              <div className={s.scope}>
                <input
                  type="search"
                  aria-label="搜索账号"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索邮箱…"
                />
                <select
                  aria-label="账号状态"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">全部状态</option>
                  <option value="enabled">可登录</option>
                  <option value="disabled">已停用</option>
                </select>
              </div>
            )}
            {period}
          </div>
        </header>

        <div className={s.accountUsageNotice}>
          <p>
            按北京时间统计已归属的 AI 请求（自 2026-11-13 启用）。
            {data && (
              <>
                {" "}
                当前范围：
                {previewData
                  ? new Date(Date.parse(data.to + "T00:00:00Z") - (days - 1) * 86400000)
                      .toISOString()
                      .slice(0, 10)
                  : data.from}{" "}
                至 {data.to}
              </>
            )}
          </p>
          {busy && <p role="status">正在读取账号用量…</p>}
          {error && (
            <p role="alert" className={s.accountUsageError}>
              {error}{" "}
              <button
                type="button"
                className={s.secondaryAction}
                onClick={() => setVersion((v) => v + 1)}
              >
                重试
              </button>
            </p>
          )}
        </div>

        {target && (
          <form onSubmit={applyAction} className={s.actionBox}>
            <strong>
              {labels[target.action]} · {target.row.email}
            </strong>
            <p>
              {target.action === "enable"
                ? "恢复后可使用原密码登录。"
                : target.action === "suspend"
                  ? "所有设备会退出，恢复前无法登录。"
                  : "所有设备会退出，之后可以重新登录。"}
            </p>
            {!previewData && (
              <label>
                管理员当前密码
                <input
                  autoComplete="current-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            <div className={s.actionBoxBtns}>
              <button
                disabled={saving}
                className={`${s.secondaryAction} ${target.action === "enable" ? s.primaryAction : s.dangerAction}`}
              >
                {saving ? "处理中…" : `确认${labels[target.action]}`}
              </button>
              <button
                disabled={saving}
                className={s.secondaryAction}
                type="button"
                onClick={() => {
                  setTarget(null);
                  setPassword("");
                }}
              >
                取消
              </button>
            </div>
          </form>
        )}

        {notice && (
          <p role="status" className={s.statusBanner}>
            {notice}
          </p>
        )}

        {selected ? (
          <>
            <div className={`${s.metrics} ${s.accountDetailMetrics}`}>
              <article>
                <span className={s.metricTop}>
                  <span>已归属请求</span>
                </span>
                <strong>{usage ? number(usage.requests) : "—"}</strong>
                <small>{usage ? `${usage.errors} 次异常` : "读取中"}</small>
              </article>
              <article>
                <span className={s.metricTop}>
                  <span>输入 Token</span>
                </span>
                <strong>
                  {usage
                    ? usage.measured
                      ? compact(usage.input)
                      : usage.requests
                        ? "—"
                        : "0"
                    : "—"}
                </strong>
                <small>有用量回执的输入</small>
              </article>
              <article>
                <span className={s.metricTop}>
                  <span>输出 Token</span>
                </span>
                <strong>
                  {usage
                    ? usage.measured
                      ? compact(usage.output)
                      : usage.requests
                        ? "—"
                        : "0"
                    : "—"}
                </strong>
                <small>有用量回执的输出</small>
              </article>
              <article>
                <span className={s.metricTop}>
                  <span>估算费用</span>
                </span>
                <strong>{totalCost(usage)}</strong>
                <small>
                  {usage
                    ? `${usage.priced} 次已计价 · ${usage.requests - usage.priced} 次未计价`
                    : "读取中"}
                </small>
              </article>
            </div>

            {usage && usage.reservedNanoCny > 0 && (
              <p className={s.privacyNote}>
                另有未计价预算占位 {yuan(usage.reservedNanoCny)}，未计入费用，不代表实际扣费。
              </p>
            )}

            {data?.events.length ? (
              <div className={s.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>功能</th>
                      <th>模型</th>
                      <th>响应</th>
                      <th className={s.numCol}>输入 / 输出 Token</th>
                      <th className={s.numCol}>估算费用</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.map((event, index) => {
                      const ok = event.outcome === "ok";
                      return (
                        <tr key={`${event.at}-${index}`}>
                          <td className={s.mutedCell}>{dateTime.format(event.at)}</td>
                          <td>
                            <b>{operations[event.operation] || "其他功能"}</b>
                          </td>
                          <td>
                            <code className={s.codePill}>{event.model}</code>
                          </td>
                          <td>
                            <span className={`${s.pill} ${ok ? s.pillGood : s.pillWarn}`}>
                              <i className={s.dot} />
                              {outcomes[event.outcome] || "未知状态"}
                            </span>
                          </td>
                          <td
                            className={s.numCol}
                            title={
                              event.input !== null && event.output !== null
                                ? `输入 ${number(event.input)} / 输出 ${number(event.output)}`
                                : undefined
                            }
                          >
                            {event.input === null || event.output === null
                              ? "—"
                              : `${compact(event.input)} / ${compact(event.output)}`}
                          </td>
                          <td className={s.numCol}>
                            <b>{cost(event.minNanoCny, event.maxNanoCny, 4)}</b>
                            {event.reservedNanoCny > 0 && (
                              <small className={s.usageSubline}>
                                占位 {yuan(event.reservedNanoCny, 4)}
                              </small>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              data && (
                <div className={s.empty}>
                  <h3>这个时段暂无已归属记录</h3>
                  <p>启用账号统计后的新调用会出现在这里，早期未归属记录不会补记到个人。</p>
                </div>
              )
            )}

            {data && (
              <div className={s.accountPages}>
                <button
                  type="button"
                  className={s.secondaryAction}
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  上一页
                </button>
                <span>第 {page} 页</span>
                <button
                  type="button"
                  className={s.secondaryAction}
                  disabled={!data.hasNext}
                  onClick={() => setPage((p) => p + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        ) : rows.length ? (
          <div className={s.tableWrap}>
            {!visibleRows.length && <p className={s.emptyInline}>没有匹配的账号。</p>}
            <table>
              <thead>
                <tr>
                  <th>账号</th>
                  <th className={s.numCol}>方案</th>
                  <th>今日调用额度</th>
                  <th className={s.numCol}>周期 Token</th>
                  <th className={s.numCol}>估算费用与占比</th>
                  <th>状态</th>
                  <th className={s.numCol}>操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const u = data?.accounts[row.id];
                  const spend = u?.maxNanoCny || 0;
                  const share = u ? Math.round((spend / totalSpend) * 100) : 0;
                  const lit = spend === 0 ? 0 : Math.max(1, Math.min(4, Math.ceil(share / 15)));
                  const tone = lit >= 3 ? s.meterHigh : lit === 2 ? s.meterMid : s.meterLow;

                  return (
                    <tr key={row.id}>
                      <td>
                        <div className={s.accountCell}>
                          <span className={s.avatar} aria-hidden="true">
                            {row.email.slice(0, 1).toUpperCase()}
                          </span>
                          <div className={s.accountMeta}>
                            <strong>{row.email}</strong>
                            <small>注册于 {date.format(new Date(row.createdAt))}</small>
                          </div>
                        </div>
                      </td>
                      <td className={s.numCol}>
                        <b>{row.planCount}</b>
                      </td>
                      <td>
                        <div className={s.usageCell}>
                          <span className={s.usage}>
                            <i
                              style={{
                                transform: `scaleX(${Math.min(row.requestCount / limit, 1)})`,
                              }}
                            />
                          </span>
                          <b>
                            {row.requestCount}/{limit}
                          </b>
                        </div>
                      </td>
                      <td
                        className={s.numCol}
                        title={
                          u?.measured ? `入 ${number(u.input)} · 出 ${number(u.output)}` : undefined
                        }
                      >
                        {u ? (
                          <>
                            <b>{u.measured ? compact(u.tokens) : u.requests ? "—" : "0"}</b>
                            <small className={s.usageSubline}>{number(u.requests)} 次请求</small>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={s.numCol}>
                        <div className={s.spendCell}>
                          <b>{totalCost(u)}</b>
                          <span
                            className={s.meter}
                            title={`占全员消耗 ${share}%`}
                            aria-hidden="true"
                          >
                            {[0, 1, 2, 3].map((i) => (
                              <i key={i} className={i < lit ? tone : undefined} />
                            ))}
                          </span>
                          <span className={s.sharePct}>{share}%</span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`${s.pill} ${
                            row.disabled
                              ? s.pillWarn
                              : row.admin
                                ? s.pillAccent
                                : row.failedLoginCount > 0
                                  ? s.pillAmber
                                  : s.pillGood
                          }`}
                        >
                          <i className={s.dot} />
                          {row.disabled
                            ? "已停用"
                            : row.admin
                              ? "管理员"
                              : row.failedLoginCount > 0
                                ? `正常 · 失败 ${row.failedLoginCount}`
                                : "可登录"}
                        </span>
                      </td>
                      <td className={s.numCol}>
                        <div className={s.rowActions}>
                          <button
                            type="button"
                            className={`${s.secondaryAction} ${s.btnSm} ${s.usageLink}`}
                            onClick={() => selectAccount(row.id)}
                          >
                            用量
                          </button>
                          {!row.admin && (
                            <div className={s.menuWrap}>
                              <button
                                type="button"
                                className={`${s.secondaryAction} ${s.btnSm} ${s.iconBtn}`}
                                aria-label="更多账号操作"
                                aria-expanded={menuId === row.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMenuId(menuId === row.id ? null : row.id);
                                }}
                              >
                                <AdminIcon name="more" />
                              </button>
                              {menuId === row.id && (
                                <div className={s.dropdown} role="menu">
                                  {(row.disabled ? ["enable"] : ["revoke", "suspend"]).map(
                                    (action) => (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        key={action}
                                        className={
                                          action === "suspend"
                                            ? s.dropDanger
                                            : action === "enable"
                                              ? s.dropGood
                                              : undefined
                                        }
                                        onClick={() => {
                                          setMenuId(null);
                                          setTarget({ row, action });
                                          setPassword("");
                                          setNotice("");
                                        }}
                                      >
                                        {labels[action]}
                                      </button>
                                    ),
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={s.empty}>
            <h3>还没有注册账号</h3>
            <p>新用户完成注册后会出现在这里。</p>
          </div>
        )}
      </section>

      {data && !selected && (
        <div className={s.accountUnassigned}>
          {[
            {
              title: "系统自动采集",
              u: data.system,
              description: "系统任务费用单独统计，不计入个人账号。",
              tag: "系统任务",
            },
            {
              title: "未归属记录",
              u: data.unattributed,
              description: "历史聚合、未标识账号或账号已不存在的请求。",
              tag: "历史归档",
            },
          ].map(({ title, u, description, tag }) => (
            <section className={s.panel} key={title}>
              <div className={s.panelHeading}>
                <h3>{title}</h3>
                <span className={`${s.pill} ${s.pillNeutral}`}>{tag}</span>
              </div>
              <p className={s.unassignedMetric}>
                <strong>{totalCost(u)}</strong>
                <span>{number(u.requests)} 次请求</span>
              </p>
              <small className={s.budgetNote}>
                {description}
                {u.requests > u.priced ? ` 另有 ${u.requests - u.priced} 次未计价。` : ""}
              </small>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

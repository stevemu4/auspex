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
const yuan = (nano: number, digits = 2) =>
  "¥" +
  (nano / 1e9).toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
function cost(min: number | null, max: number | null, digits = 2) {
  if (min === null || max === null) return "—";
  const a = yuan(min, digits),
    b = yuan(max, digits);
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
  studio: "AI 创作室",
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
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [target, setTarget] = useState<{ row: AdminRow; action: string } | null>(null),
    [password, setPassword] = useState(""),
    [notice, setNotice] = useState(""),
    [saving, setSaving] = useState(false);
  const [demoStates, setDemoStates] = useState<Record<string, boolean>>({});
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
        if (target.action !== "revoke")
          setDemoStates((s) => ({ ...s, [target.row.id]: target.action === "suspend" }));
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
  const [days, setDays] = useState(7),
    [accountId, setAccountId] = useState<string | null>(null),
    [page, setPage] = useState(1),
    [version, setVersion] = useState(0);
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
        if (!controller.signal.aborted)
          setResult({ key, error: error instanceof Error ? error.message : "用量读取失败" });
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
  function selectAccount(id: string | null) {
    setPage(1);
    setAccountId(id);
  }
  const period = (
    <div className={s.segment} aria-label="账号用量统计范围">
      {[1, 7, 30, 90].map((n) => (
        <button
          key={n}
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
            {selected && (
              <button className={s.secondaryAction} onClick={() => selectAccount(null)}>
                ← 返回账号列表
              </button>
            )}
            {period}
          </div>
        </header>
        <div className={s.accountUsageNotice}>
          <p>
            按北京时间统计已归属的 AI 请求。账号归属记录于 2026-11-13
            启用，早期未标识账号的调用无法追溯，历史缺失不代表没有使用。
          </p>
          {data && (
            <small>
              统计范围：
              {previewData
                ? new Date(Date.parse(data.to + "T00:00:00Z") - (days - 1) * 86400000)
                    .toISOString()
                    .slice(0, 10)
                : data.from}{" "}
              至 {data.to} · 人民币估算，实际扣费以供应商账单为准
            </small>
          )}
          {busy && <p role="status">正在读取账号用量…</p>}
          {error && (
            <p role="alert" className={s.accountUsageError}>
              {error}{" "}
              <button className={s.secondaryAction} onClick={() => setVersion((v) => v + 1)}>
                重试
              </button>
            </p>
          )}
        </div>
        {!selected && (
          <div className={s.scope}>
            <label>
              搜索账号{" "}
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="输入邮箱"
              />
            </label>
            <label>
              账号状态{" "}
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">全部</option>
                <option value="enabled">可登录</option>
                <option value="disabled">已停用</option>
              </select>
            </label>
          </div>
        )}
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
                管理员当前密码{" "}
                <input
                  autoComplete="current-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            <button disabled={saving} className={s.secondaryAction}>
              确认{labels[target.action]}
            </button>{" "}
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
          </form>
        )}
        {notice && <p role="status">{notice}</p>}
        {selected ? (
          <>
            <div className={`${s.metrics} ${s.accountDetailMetrics}`}>
              {[
                [
                  "已归属请求",
                  usage ? number(usage.requests) : "—",
                  usage ? `${usage.errors} 次异常` : "读取中",
                ],
                [
                  "输入 Token",
                  usage ? (usage.measured ? number(usage.input) : usage.requests ? "—" : "0") : "—",
                  "有用量回执的输入",
                ],
                [
                  "输出 Token",
                  usage
                    ? usage.measured
                      ? number(usage.output)
                      : usage.requests
                        ? "—"
                        : "0"
                    : "—",
                  "有用量回执的输出",
                ],
                [
                  "估算费用",
                  totalCost(usage),
                  usage
                    ? `${usage.priced} 次已计价 · ${usage.requests - usage.priced} 次未计价`
                    : "读取中",
                ],
              ].map(([label, value, note], i) => (
                <article key={label} className={i === 3 ? s.featureMetric : undefined}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                  <small>{note}</small>
                </article>
              ))}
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
                      <th>输入 / 输出 Token</th>
                      <th>估算费用</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.map((event, index) => (
                      <tr key={`${event.at}-${index}`}>
                        <td>{dateTime.format(event.at)}</td>
                        <td>{operations[event.operation] || "其他功能"}</td>
                        <td>{event.model}</td>
                        <td>{outcomes[event.outcome] || "未知状态"}</td>
                        <td>
                          {event.input === null || event.output === null
                            ? "—"
                            : `${number(event.input)} / ${number(event.output)}`}
                        </td>
                        <td>
                          {cost(event.minNanoCny, event.maxNanoCny, 4)}
                          {event.reservedNanoCny > 0 && (
                            <small className={s.usageSubline}>
                              占位 {yuan(event.reservedNanoCny, 4)}
                            </small>
                          )}
                        </td>
                      </tr>
                    ))}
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
                  className={s.secondaryAction}
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  上一页
                </button>
                <span>第 {page} 页</span>
                <button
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
            {!visibleRows.length && <p>没有匹配的账号。</p>}
            <table>
              <thead>
                <tr>
                  <th>账号</th>
                  <th>注册时间</th>
                  <th>方案</th>
                  <th>今日方案调用</th>
                  <th>AI 用量</th>
                  <th>估算费用</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, index) => {
                  const u = data?.accounts[row.id];
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className={s.accountCell}>
                          <span className={s.index}>{String(index + 1).padStart(2, "0")}</span>
                          <div className={s.accountMeta}>
                            <strong>{row.email}</strong>
                            <small>{row.id.slice(0, 8)}</small>
                          </div>
                        </div>
                      </td>
                      <td>{date.format(new Date(row.createdAt))}</td>
                      <td>{row.planCount}</td>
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
                      <td>
                        {u ? (
                          <>
                            <b>{u.measured ? number(u.tokens) : u.requests ? "—" : "0"}</b>
                            <small className={s.usageSubline}>
                              {u.measured
                                ? `入 ${number(u.input)} · 出 ${number(u.output)}`
                                : u.requests
                                  ? "暂无 Token 回执"
                                  : "暂无已归属记录"}
                            </small>
                            <small className={s.usageSubline}>
                              {number(u.requests)} 次已归属请求
                              {u.requests > u.measured
                                ? ` · ${u.requests - u.measured} 次无 Token 回执`
                                : ""}
                            </small>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <b>{totalCost(u)}</b>
                        {u && u.requests > u.priced && (
                          <small className={s.usageSubline}>{u.requests - u.priced} 次未计价</small>
                        )}
                      </td>
                      <td>
                        <span className={s.normal}>
                          {row.disabled
                            ? "已停用"
                            : row.admin
                              ? "管理员"
                              : row.failedLoginCount > 0
                                ? `正常 · 历史失败 ${row.failedLoginCount} 次`
                                : "可登录"}
                        </span>
                      </td>
                      <td>
                        <button
                          className={`${s.secondaryAction} ${s.usageLink}`}
                          onClick={() => selectAccount(row.id)}
                        >
                          查看用量
                        </button>
                        {!row.admin &&
                          (row.disabled ? ["enable"] : ["suspend", "revoke"]).map((action) => (
                            <button
                              type="button"
                              className={s.secondaryAction}
                              key={action}
                              onClick={() => {
                                setTarget({ row, action });
                                setPassword("");
                                setNotice("");
                              }}
                            >
                              {labels[action]}
                            </button>
                          ))}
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
              icon: "activity",
            },
            {
              title: "未归属记录",
              u: data.unattributed,
              description: "历史聚合、未标识账号或账号已不存在的请求。",
              icon: "users",
            },
          ].map(({ title, u, description, icon }) => (
            <section className={s.panel} key={title}>
              <div className={s.panelHeading}>
                <h3>{title}</h3>
                <AdminIcon name={icon} />
              </div>
              <p>
                <strong>{totalCost(u)}</strong>
                <span>{number(u.requests)} 次请求</span>
              </p>
              <small>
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

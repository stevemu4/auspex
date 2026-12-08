"use client";
import { useState } from "react";
import Link from "next/link";
import type { StoredProviderUsage } from "../../../shared/provider-metering";
import { AdminIcon } from "./admin-tabs";
import s from "./admin.module.css";

type Usage = StoredProviderUsage["deepseek"];

const number = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("zh-CN"));
const compact = (n: number | undefined) => {
  if (n === undefined) return "—";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return n.toLocaleString("zh-CN");
};
const money = (n: number) =>
  "¥" + (n / 1e9).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function amount(u: Usage | null) {
  if (!u || (!u.costedRequests && u.requests)) return "—";
  const low = money(u.minNanoCny || 0);
  const high = money(u.maxNanoCny || 0);
  return low === high ? high : `${low} – ${high}`;
}

export function UsageOverview({
  usage,
  series,
  budget,
  gateEnabled,
  date,
}: {
  usage: Usage | null;
  series: { date: string; usage: Usage | null }[];
  budget: number | null;
  gateEnabled: boolean;
  date: string;
}) {
  const unpriced = usage ? Math.max(0, usage.requests - (usage.costedRequests || 0)) : 0;
  const totalTokens = usage ? (usage.promptTokens || 0) + (usage.completionTokens || 0) : 0;
  const inPct =
    totalTokens && usage ? Math.round(((usage.promptTokens || 0) / totalTokens) * 100) : 0;
  const outPct = totalTokens ? 100 - inPct : 0;
  const pricedPct = usage?.requests
    ? Math.round(((usage.costedRequests || 0) / usage.requests) * 100)
    : 100;

  const sparkSeries = series.slice(-7);
  const sparkValues = sparkSeries.map((r) => r.usage?.maxNanoCny || 0);
  const sparkMax = Math.max(1, ...sparkValues);

  return (
    <>
      <section className={s.metrics} aria-label="今日 AI 用量">
        <article>
          <span className={s.metricTop}>
            <span>今日估算费用</span>
            <i className={`${s.iconBadge} ${s.badgeAccent}`}>
              <AdminIcon name="coins" />
            </i>
          </span>
          <div className={s.metricSplit}>
            <div>
              <strong>{amount(usage)}</strong>
              <small>
                {!usage
                  ? "用量暂不可用"
                  : unpriced
                    ? `${unpriced} 次未计价，另计预算占位`
                    : "人民币 · 按已记录请求估算"}
              </small>
            </div>
            <div className={s.spark} aria-hidden="true">
              {sparkSeries.map((r, i) => {
                const v = r.usage?.maxNanoCny || 0;
                const h = Math.max(16, Math.round((v / sparkMax) * 100));
                return (
                  <span
                    key={r.date + i}
                    className={r.date === date ? s.sparkToday : undefined}
                    style={{ height: `${h}%` }}
                  />
                );
              })}
            </div>
          </div>
        </article>

        <article>
          <span className={s.metricTop}>
            <span>模型与工具请求</span>
            <i className={`${s.iconBadge} ${s.badgeGood}`}>
              <AdminIcon name="activity" />
            </i>
          </span>
          <strong>{number(usage?.requests)}</strong>
          <div className={s.metricMeta}>
            <span className={`${s.pill} ${s.pillGood}`}>
              <i className={s.dot} />含 {number(usage?.toolRequests ?? 0)} 次工具请求
            </span>
          </div>
        </article>

        <article>
          <span className={s.metricTop}>
            <span>输入 / 输出 Token</span>
            <i className={`${s.iconBadge} ${s.badgeAmber}`}>
              <AdminIcon name="input" />
            </i>
          </span>
          <div className={s.metricInline}>
            <strong>{usage ? compact(totalTokens) : "—"}</strong>
            <small>{totalTokens ? `入 ${inPct}% · 出 ${outPct}%` : "暂无 Token 记录"}</small>
          </div>
          <div className={s.ratioBar} aria-hidden="true">
            <span className={s.ratioIn} style={{ width: `${inPct}%` }} />
            <span className={s.ratioOut} style={{ width: `${outPct}%` }} />
          </div>
        </article>

        <article>
          <span className={s.metricTop}>
            <span>已计价覆盖率</span>
            <i className={`${s.iconBadge} ${s.badgePurple}`}>
              <AdminIcon name="check" />
            </i>
          </span>
          <strong>{usage ? `${pricedPct}%` : "—"}</strong>
          <small>
            {usage
              ? `${number(usage.costedRequests || 0)} / ${number(usage.requests)} 次已精确计价`
              : "数据读取失败，请刷新重试"}
          </small>
        </article>
      </section>
      <UsageAnalysis {...{ usage, series, budget, gateEnabled, date }} />
    </>
  );
}

export function UsageAnalysis({
  usage,
  series,
  budget,
  gateEnabled,
  date,
}: {
  usage: Usage | null;
  series: { date: string; usage: Usage | null }[];
  budget: number | null;
  gateEnabled: boolean;
  date: string;
}) {
  const [metric, setMetric] = useState<"cost" | "tokens" | "calls">("cost");
  const [hovered, setHovered] = useState<number | null>(null);

  const [range, setRange] = useState(7);
  const [selected, setSelected] = useState(date);
  const visible = series.slice(-range);
  const chosen = visible.find((row) => row.date === selected) ?? visible[visible.length - 1];
  const gridStyle = { gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` };
  const value = (u: Usage | null) =>
    !u
      ? null
      : metric === "tokens"
        ? u.totalTokens
        : metric === "calls"
          ? u.requests
          : !u.costedRequests && u.requests
            ? null
            : u.maxNanoCny || 0;

  const validVals = visible.map((r) => value(r.usage)).filter((v): v is number => v !== null);
  const highest = Math.max(1, ...validVals);
  const avg = validVals.length ? validVals.reduce((a, b) => a + b, 0) / validVals.length : 0;
  const hasCapLine = metric === "cost" && budget !== null && budget > 0;
  const refVal = hasCapLine ? budget * 1e9 : avg;
  const ceil = Math.max(highest, refVal, 1) * 1.15;

  const fmtAxis = (v: number) => {
    if (metric === "cost") return "¥" + (v / 1e9).toFixed(v >= 1e10 ? 0 : 1);
    if (metric === "tokens") return compact(v);
    return Math.round(v).toLocaleString("zh-CN");
  };

  const reserved = usage?.unpricedNanoCny ?? 0;
  const spent = usage ? (usage.maxNanoCny || 0) + reserved : null;
  const percent =
    spent !== null && budget !== null && budget > 0
      ? Math.floor((spent / (budget * 1e9)) * 100)
      : null;
  const over = percent !== null && percent >= 100;
  const near = percent !== null && percent >= 80 && !over;
  const activeRow = hovered !== null ? visible[hovered] : null;

  return (
    <div className={s.analysis}>
      <section className={s.panel} id="usage-trend">
        <div className={s.panelHeading}>
          <div>
            <div className={s.titleRow}>
              <h3>近 {range} 天用量趋势</h3>
              <span className={s.tag}>日均 {fmtAxis(avg)}</span>
            </div>
            <p>按北京时间统计 · 选择日期查看服务明细</p>
          </div>
          <div className={s.segment} aria-label="趋势指标">
            {(
              [
                ["cost", "费用"],
                ["tokens", "Token"],
                ["calls", "请求量"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={metric === key}
                onClick={() => setMetric(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className={s.segment} aria-label="趋势时间范围">
          {[7, 30].map((days) => (
            <button key={days} aria-pressed={range === days} onClick={() => setRange(days)}>
              近 {days} 天
            </button>
          ))}
        </div>
        <div className={s.chartStage} data-month={range === 30}>
          {activeRow && (
            <div className={s.chartTooltip} role="status">
              <div className={s.tooltipHead}>
                <strong>
                  {activeRow.date.slice(5)}
                  {activeRow.date === date ? "（今日）" : ""}
                </strong>
              </div>
              {activeRow.usage ? (
                <div className={s.tooltipRows}>
                  <div>
                    <span>费用</span>
                    <b>{amount(activeRow.usage)}</b>
                  </div>
                  <div>
                    <span>Token</span>
                    <b>{compact(activeRow.usage.totalTokens)}</b>
                  </div>
                  <div>
                    <span>请求</span>
                    <b>{number(activeRow.usage.requests)} 次</b>
                  </div>
                </div>
              ) : (
                <div className={s.tooltipEmpty}>暂无可用数据</div>
              )}
            </div>
          )}

          <div className={s.chartFrame}>
            <div className={s.yaxis} aria-hidden="true">
              {[1, 0.66, 0.33, 0].map((r) => (
                <span key={r}>{fmtAxis(ceil * r)}</span>
              ))}
            </div>
            <div className={s.chartMain}>
              <div className={s.chartPlot}>
                <div className={s.chartGrid} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                {refVal > 0 && (
                  <div
                    className={s.refLine}
                    style={{ bottom: `${Math.min(95, Math.max(5, (refVal / ceil) * 100))}%` }}
                    aria-hidden="true"
                  >
                    <span>
                      {hasCapLine ? "上限 " : "均值 "}
                      {fmtAxis(refVal)}
                    </span>
                  </div>
                )}
                <div className={s.chart} style={gridStyle}>
                  {visible.map((row, idx) => {
                    const n = value(row.usage);
                    const label =
                      n === null
                        ? "暂无可用数据"
                        : metric === "cost"
                          ? amount(row.usage)
                          : number(n) + (metric === "calls" ? " 次" : " Token");
                    return (
                      <div
                        className={s.barSlot}
                        key={row.date}
                        onMouseEnter={() => setHovered(idx)}
                        onMouseLeave={() => setHovered(null)}
                        onFocus={() => setHovered(idx)}
                        onBlur={() => setHovered(null)}
                      >
                        <button
                          type="button"
                          className={s.barArea}
                          aria-pressed={chosen?.date === row.date}
                          onClick={() => setSelected(row.date)}
                          aria-label={`${row.date} ${label}`}
                        >
                          {n === null ? (
                            <span className={s.missingBar}>—</span>
                          ) : (
                            <i
                              className={row.date === date ? s.todayBar : undefined}
                              style={{ height: n ? `${Math.max(3, (100 * n) / ceil)}%` : "2px" }}
                            />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className={s.xaxis} style={gridStyle}>
                {visible.map((row, i) => (
                  <small key={row.date} className={row.date === date ? s.todayLabel : undefined}>
                    {row.date === date
                      ? "今日"
                      : range === 7 || i % 7 === 0
                        ? row.date.slice(5).replace("-", "/")
                        : ""}
                  </small>
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className={s.chartNote}>
          <i /> 历史已记录 <i /> 今日<span>横线表示暂无数据；费用不含未计价占位。</span>
        </p>
        {chosen && (
          <div className={s.dailyDetail} aria-live="polite">
            <header>
              <h4>服务明细</h4>
              <div className={s.dayStepper}>
                <button
                  aria-label="前一天"
                  disabled={visible.indexOf(chosen) === 0}
                  onClick={() => setSelected(visible[visible.indexOf(chosen) - 1].date)}
                >
                  ‹
                </button>
                <time>{chosen.date}</time>
                <button
                  aria-label="后一天"
                  disabled={chosen === visible[visible.length - 1]}
                  onClick={() => setSelected(visible[visible.indexOf(chosen) + 1].date)}
                >
                  ›
                </button>
              </div>
            </header>
            <table>
              <thead>
                <tr>
                  <th>服务</th>
                  <th>调用次数</th>
                  <th>估算费用</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>
                    DeepSeek <small>模型与工具</small>
                  </th>
                  <td>{number(chosen.usage?.requests)}</td>
                  <td>{amount(chosen.usage)}</td>
                </tr>
              </tbody>
            </table>
            <p>费用图仅统计已计价的模型请求。</p>
          </div>
        )}
      </section>

      <section className={s.panel}>
        <div className={s.panelHeading}>
          <div>
            <h3>今日费用上限</h3>
            <p>全站共享 · 每日北京时间重置</p>
          </div>
          <span
            className={`${s.pill} ${
              !gateEnabled || percent === null
                ? s.pillNeutral
                : over
                  ? s.pillWarn
                  : near
                    ? s.pillAmber
                    : s.pillGood
            }`}
          >
            {gateEnabled && percent !== null && <i className={s.dot} />}
            {!gateEnabled
              ? "未启用"
              : percent === null
                ? "暂不可用"
                : over
                  ? `已达上限 ${percent}%`
                  : near
                    ? `接近上限 ${percent}%`
                    : `正常 · ${percent}%`}
          </span>
        </div>

        <div className={s.budgetNumber}>
          <strong>{spent === null ? "—" : money(spent)}</strong>
          <span>/ {budget === null ? "上限暂不可用" : money(budget * 1e9)}</span>
        </div>

        {percent !== null && (
          <div
            className={s.progressTrack}
            role="progressbar"
            aria-label="今日预算占用"
            aria-valuenow={Math.min(percent, 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`${s.progressFill} ${over ? s.progressOver : near ? s.progressNear : ""}`}
              style={{ width: `${Math.min(percent, 100)}%` }}
            />
          </div>
        )}

        <p className={s.budgetNote}>
          {!gateEnabled
            ? "费用拦截当前未启用。"
            : percent === null
              ? "预算数据暂不可用，请刷新重试。"
              : percent >= 100
                ? "今日已达费用上限，新的付费调用将暂停。"
                : `已占用每日上限的 ${percent}%，达到上限后暂停新的付费调用。`}
        </p>

        <div className={s.budgetDetails}>
          <span>
            已计价估算上限<b>{usage ? money(usage.maxNanoCny || 0) : "—"}</b>
          </span>
          <span>
            未计价预算占位<b>{usage ? money(reserved) : "—"}</b>
          </span>
        </div>

        <Link className={s.budgetLink} href="/admin/collection?section=settings">
          管理费用上限 <span aria-hidden="true">↗</span>
        </Link>
      </section>
    </div>
  );
}

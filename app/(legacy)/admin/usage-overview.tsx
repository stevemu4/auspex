"use client";
import { useState } from "react";
import Link from "next/link";
import type { StoredProviderUsage } from "../../../shared/provider-metering";
import { AdminIcon } from "./admin-tabs";
import s from "./admin.module.css";
type Usage = StoredProviderUsage["deepseek"];
const number = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("zh-CN"));
const money = (n: number) =>
  "¥" + (n / 1e9).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function amount(u: Usage | null) {
  if (!u || (!u.costedRequests && u.requests)) return "—";
  const low = money(u.minNanoCny || 0),
    high = money(u.maxNanoCny || 0);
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
  return (
    <>
      <div className={s.viewHeading}>
        <div>
          <h3>研究、分析与采集</h3>
        </div>
        <span className={s.dateBadge}>{date} · 今日 · 北京时间</span>
      </div>
      <section className={s.metrics} aria-label="今日 AI 用量">
        {[
          {
            label: "估算费用",
            value: amount(usage),
            note: !usage
              ? "用量暂不可用"
              : unpriced
                ? `${unpriced} 次未计价，另计预算占位`
                : "人民币 · 按已记录请求估算",
            icon: "coins",
          },
          {
            label: "模型与工具请求",
            value: number(usage?.requests),
            note: usage
              ? `含 ${number(usage.toolRequests ?? 0)} 次工具请求`
              : "数据读取失败，请刷新重试",
            icon: "activity",
          },
          {
            label: "输入 Token",
            value: number(usage?.promptTokens),
            note: "已记录的输入用量",
            icon: "input",
          },
          {
            label: "输出 Token",
            value: number(usage?.completionTokens),
            note: "已记录的模型输出量",
            icon: "output",
          },
        ].map((item, i) => (
          <article key={item.label} className={i === 0 ? s.featureMetric : undefined}>
            <span>
              {item.label}
              <AdminIcon name={item.icon} />
            </span>
            <strong>{item.value}</strong>
            <small>{item.note}</small>
          </article>
        ))}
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
  const highest = Math.max(1, ...series.map((row) => value(row.usage) ?? 0));
  const reserved = usage?.unpricedNanoCny ?? 0;
  const spent = usage ? (usage.maxNanoCny || 0) + reserved : null;
  const percent =
    spent !== null && budget !== null ? Math.floor((spent / (budget * 1e9)) * 100) : null;
  return (
    <div className={s.analysis}>
      <section className={s.panel}>
        <div className={s.panelHeading}>
          <div>
            <h3>用量趋势</h3>
            <p>近 7 天 · 按北京时间统计</p>
          </div>
          <div className={s.segment} aria-label="趋势指标">
            {(
              [
                ["cost", "费用"],
                ["tokens", "Token"],
                ["calls", "请求量"],
              ] as const
            ).map(([key, label]) => (
              <button key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className={s.chart}>
          {series.map((row) => {
            const n = value(row.usage);
            const label =
              n === null
                ? "暂无可用数据"
                : metric === "cost"
                  ? amount(row.usage)
                  : number(n) + (metric === "calls" ? " 次" : " Token");
            return (
              <div className={s.barSlot} key={row.date}>
                <div
                  className={s.barArea}
                  tabIndex={0}
                  role="img"
                  aria-label={`${row.date} ${label}`}
                  data-tooltip={`${row.date.slice(5)} · ${label}`}
                >
                  {n === null ? (
                    <span className={s.missingBar}>—</span>
                  ) : (
                    <i
                      className={row.date === date ? s.todayBar : undefined}
                      style={{ height: n ? `${Math.max(1, (100 * n) / highest)}%` : "2px" }}
                    />
                  )}
                </div>
                <small>{row.date.slice(5).replace("-", "/")}</small>
              </div>
            );
          })}
        </div>
        <p className={s.chartNote}>
          <i /> 已记录用量 <i /> 今日<span>横线表示暂无数据；费用不含未计价占位。</span>
        </p>
      </section>
      <section className={s.panel}>
        <div className={s.panelHeading}>
          <div>
            <h3>今日费用上限</h3>
            <p>全站共享 · 每日北京时间重置</p>
          </div>
          <AdminIcon name="wallet" />
        </div>
        <div className={s.budgetNumber}>
          <strong>{spent === null ? "—" : money(spent)}</strong>
          <span>/ {budget === null ? "上限暂不可用" : money(budget * 1e9)}</span>
        </div>
        {percent !== null && (
          <progress aria-label="今日预算占用" value={Math.min(percent, 100)} max={100} />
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
        <Link className={s.budgetLink} href="/admin/collection">
          管理费用上限 <span aria-hidden="true">↗</span>
        </Link>
      </section>
    </div>
  );
}

"use client";
import { useEffect, useState } from "react";
import s from "../../(legacy)/admin/admin.module.css";
import { formatNanoCny } from "../../../shared/model-pricing";
import { UsageAnalysis } from "../../(legacy)/admin/usage-overview";
import type { StoredProviderUsage } from "../../../shared/provider-metering";
type Usage = StoredProviderUsage["deepseek"];
type Row = {
  at: number;
  account: string;
  mode: string;
  model: string;
  outcome: string;
  input: number | null;
  output: number | null;
  images: number;
  estimate: number | null;
  basis: string;
  reserved: number;
};
export default function StudioUsage({
  today,
  usage,
  budget,
  gateEnabled,
}: {
  today: string;
  usage: Usage | null;
  budget: number | null;
  gateEnabled: boolean;
}) {
  const [day, setDay] = useState(today),
    [rows, setRows] = useState<Row[] | null>(null),
    [error, setError] = useState("");
  const [series, setSeries] = useState<{ date: string; usage: Usage }[]>([]);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => {
      setRows(null);
      setRevision((n) => n + 1);
    };
    window.addEventListener("studio-config-updated", refresh);
    return () => window.removeEventListener("studio-config-updated", refresh);
  }, []);
  useEffect(() => {
    if (!day) return;
    const c = new AbortController();
    fetch("/api/admin/studio?day=" + encodeURIComponent(day) + "&trend=1", {
      cache: "no-store",
      signal: c.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (!c.signal.aborted) {
          setRows(d.rows);
          setSeries(d.series);
          setError("");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [day, revision]);
  const modes: Record<string, string> = { text: "仅对话", auto: "自动", image: "生图" };
  const states: Record<string, string> = {
    ok: "成功",
    http_error: "供应商拒绝",
    aborted: "连接中断",
    invalid_response: "结果异常",
    in_flight: "处理中",
  };
  return (
    <section>
      <h3>创作室用量</h3>
      <label>
        统计日期（北京时间）
        <input
          type="date"
          max={today}
          value={day}
          onChange={(e) => {
            setRows(null);
            setError("");
            setDay(e.target.value);
          }}
        />
      </label>
      {error ? (
        <p role="alert">{error}</p>
      ) : rows ? (
        <>
          <div className={s.metrics} aria-label="所选日期创作室用量">
            <article className={s.featureMetric}>
              <span>估算费用</span>
              <strong>
                {rows.length && rows.every((r) => r.estimate === null)
                  ? "待计价"
                  : formatNanoCny(rows.reduce((n, r) => n + (r.estimate ?? 0), 0)).replace(
                      /(\.\d{2}\d*?)0+$/,
                      "$1",
                    )}
              </strong>
              <small>{rows.filter((r) => r.estimate === null).length} 次待计价 · 人民币</small>
            </article>
            <article>
              <span>请求量</span>
              <strong>{rows.length}</strong>
              <small>生成 {rows.reduce((n, r) => n + r.images, 0)} 张图片</small>
            </article>
            <article>
              <span>输入 Token</span>
              <strong>{rows.reduce((n, r) => n + (r.input ?? 0), 0).toLocaleString()}</strong>
              <small>已报告用量</small>
            </article>
            <article>
              <span>输出 Token</span>
              <strong>{rows.reduce((n, r) => n + (r.output ?? 0), 0).toLocaleString()}</strong>
              <small>已报告用量</small>
            </article>
          </div>
          <p>
            金额优先采用调用时的费率，历史记录按当前匹配模型试算。待计价记录的预算占位共{" "}
            {formatNanoCny(
              rows.filter((r) => r.estimate === null).reduce((n, r) => n + r.reserved, 0),
            )}
            ，实际扣费以供应商账单为准。
          </p>
          <UsageAnalysis {...{ series, usage, budget, gateEnabled }} date={today} />
          <h3>调用记录</h3>
          {!rows.length && <p>当天没有创作室调用记录。</p>}
          {rows.length > 0 && (
            <div className="studio-table">
              <table>
                <thead>
                  <tr>
                    {[
                      "时间",
                      "账号 / 访客",
                      "模式",
                      "模型",
                      "输入 / 输出",
                      "图片",
                      "估算费用",
                      "状态",
                    ].map((l) => (
                      <th key={l}>{l}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.at + ":" + i}>
                      <td>
                        {new Date(r.at).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai" })}
                      </td>
                      <td>
                        {r.account.startsWith("guest-")
                          ? "访客 " + r.account.slice(6, 14)
                          : r.account}
                      </td>
                      <td>{modes[r.mode]}</td>
                      <td>{r.model}</td>
                      <td>
                        {r.input ?? "—"} / {r.output ?? "—"}
                      </td>
                      <td>{r.images}</td>
                      <td>
                        {r.estimate === null ? "待计价" : formatNanoCny(r.estimate)}
                        {r.estimate !== null && <small> · {r.basis}</small>}
                      </td>
                      <td>{states[r.outcome] ?? r.outcome}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <p>{day ? "正在读取用量…" : "请选择统计日期。"}</p>
      )}
    </section>
  );
}

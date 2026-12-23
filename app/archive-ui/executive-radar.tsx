"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Sparkles, Radar } from "lucide-react";
import type { ExecutiveRadar } from "../../lib/intelligence/engine";
import s from "./executive-radar.module.css";

export function ExecutiveRadarBanner() {
  const [data, setData] = useState<ExecutiveRadar | null>(null);
  const [collapsed, setCollapsed] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, reload] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/intelligence", { cache: "no-store", signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (d && !ctrl.signal.aborted) setData(d as ExecutiveRadar);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [retry]);

  if (!data)
    return failed ? (
      <p role="alert">
        简报暂不可用。
        <button
          onClick={() => {
            setFailed(false);
            reload((n) => n + 1);
          }}
        >
          重试
        </button>
      </p>
    ) : null;

  return (
    <section className={s.radar} aria-label="今日观兆简报与跨模块异动雷达">
      <div className={s.radarHead}>
        <div>
          <div className={s.kicker}>
            <Radar size={12} style={{ display: "inline", marginRight: 5 }} />
            EXECUTIVE INTELLIGENCE BRIEFING · 跨模块观兆雷达
          </div>
          <h2>样本速览</h2>
        </div>
        <div className={s.headLinks}>
          <Link className={s.linkBtn} href="/ask">
            <Sparkles size={12} /> 跨库智能研究 <ArrowUpRight size={12} />
          </Link>
          <Link className={s.linkBtn} href="/ask?tab=concept">
            正向企划生成 <ArrowUpRight size={12} />
          </Link>
          {process.env.NODE_ENV === "development" && (
            <Link className={s.linkBtn} href="/design-lab">
              视觉对比实验室 <ArrowUpRight size={12} />
            </Link>
          )}
          <button
            type="button"
            className={s.linkBtn}
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <>
                展开简报 <ChevronDown size={13} />
              </>
            ) : (
              <>
                收起 <ChevronUp size={13} />
              </>
            )}
          </button>
        </div>
      </div>

      {
        <>
          {!collapsed && (
            <div className={s.kpiStrip}>
              <div className={s.kpi}>
                <small>追踪品牌 / 案卷</small>
                <strong>
                  {data.kpis.brandsCount} / {data.kpis.totalCases}
                </strong>
              </div>
              <div className={s.kpi}>
                <small>近 35 天开始的活动</small>
                <strong>{data.kpis.recentCases35d} 场</strong>
              </div>
              <div className={s.kpi}>
                <small>活动门槛中位数</small>
                <strong>
                  {data.kpis.medianThresholdYuan ? `¥${data.kpis.medianThresholdYuan}` : "—"}
                </strong>
              </div>
              <div className={s.kpi}>
                <small>关联包材参考</small>
                <strong>{data.kpis.packagingCount} 件</strong>
              </div>
              <div className={s.kpi}>
                <small>官号爆发笔记</small>
                <strong>{data.kpis.xhsBreakouts} 篇</strong>
              </div>
            </div>
          )}
          {data.signals.length > 0 && (
            <div className={s.signalGrid}>
              {data.signals.slice(0, collapsed ? 2 : undefined).map((sig) => (
                <article key={sig.id} className={s.signalCard} data-sev={sig.severity}>
                  <div className={s.sigMeta}>
                    <span className={s.tag}>{sig.tag}</span>
                    <span className={s.layerTag}>
                      {sig.layer}
                      {sig.confidence ? ` · ${sig.confidence}` : ""}
                    </span>
                  </div>
                  <strong>{sig.title}</strong>
                  <p>{sig.summary}</p>
                  {sig.citations.length > 0 && (
                    <div className={s.cites}>
                      {sig.citations.map((c) => (
                        <Link key={c.code} href={c.href} className={s.citePill} prefetch={false}>
                          [{c.code}] {c.brand}
                        </Link>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}

          {!collapsed && (
            <div className={s.scopeFoot}>
              {data.scopeNotes.map((note) => (
                <span key={note}>· {note}</span>
              ))}
            </div>
          )}
        </>
      }
    </section>
  );
}

"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { OpsAlert } from "../../lib/ops/alerts";
import s from "./ops-alerts.module.css";
type Snapshot = { checkedAt: string; alerts: OpsAlert[] };
async function readAlerts(): Promise<Snapshot> {
  const r = await fetch("/api/admin/alerts", { cache: "no-store" }),
    j = await r.json();
  if (!r.ok) throw Error(j.error || "告警状态无法读取");
  return j;
}
export function OpsAlerts() {
  const [data, setData] = useState<{ checkedAt: string; alerts: OpsAlert[] } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/alerts", { cache: "no-store" }),
        j = await r.json();
      if (!r.ok) throw Error(j.error || "告警状态无法读取");
      setData(j);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "告警状态无法读取");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    readAlerts()
      .then((j) => {
        if (active) {
          setData(j);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "告警状态无法读取");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    const onFocus = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);
  if (data && !error && data.alerts.length === 0) {
    return (
      <section aria-label="运行告警" className={s.panel}>
        <header>
          <div>
            <strong>运行状态正常</strong>
            <span className={s.count}>无告警</span>
          </div>
          <small>
            检查于 {new Date(data.checkedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
          </small>
        </header>
      </section>
    );
  }
  return (
    <section aria-label="运行告警" className={s.panel}>
      <header>
        <div>
          <strong>运行提醒</strong>
          {data && (
            <span className={s.count}>
              {data.alerts.length ? `${data.alerts.length} 项需关注` : "本次未发现告警"}
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void load();
          }}
        >
          {busy ? "正在检查…" : "刷新状态"}
        </button>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : data ? (
        <>
          {data.alerts.length > 0 && (
            <ul>
              {data.alerts.map((a) => (
                <li key={a.id} data-level={a.level}>
                  <span className={s.dot} aria-hidden="true" />
                  <Link href={a.href}>
                    {a.message}
                    <span aria-hidden="true">↗</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <footer>
            检查于 {new Date(data.checkedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}{" "}
            · 站内提醒
          </footer>
        </>
      ) : (
        <p>正在读取运行状态…</p>
      )}
    </section>
  );
}

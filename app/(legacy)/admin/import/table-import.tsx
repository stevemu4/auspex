"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import type { ImportRow } from "../../../../lib/archive/table-import";
import s from "./table-import.module.css";
type Result = { status: "created" | "existing" | "error"; id?: string; error?: string };
export function TableImport() {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const fileVersion = useRef(0);
  async function load(file?: File) {
    const version = ++fileVersion.current;
    setError("");
    setRows([]);
    setResults({});
    if (!file) return;
    try {
      if (file.size > 80_000_000) throw new Error("导入包超过 80 MB，请拆分批次。");
      const text = await file.text();
      if (version !== fileVersion.current) return;
      const data = JSON.parse(text);
      if (
        data.schema !== "auspex-case-import-v1" ||
        !Array.isArray(data.cases) ||
        !data.cases.length ||
        data.cases.length > 100
      )
        throw new Error("请选择整理后的 AUSPEX 导入包（JSON），每批最多 100 条。");
      const ids = new Set();
      for (const row of data.cases) {
        if (
          row.schema !== data.schema ||
          typeof row.externalId !== "string" ||
          typeof row.brand !== "string" ||
          typeof row.title !== "string" ||
          !Array.isArray(row.images) ||
          !Array.isArray(row.sources) ||
          typeof row.status !== "string"
        )
          throw new Error("案例字段不完整。");
        const key = row.datasetId + ":" + row.externalId;
        if (ids.has(key)) throw new Error("同一批次中有重复案例编号。");
        ids.add(key);
      }
      setRows(data.cases);
    } catch (e) {
      if (version !== fileVersion.current) return;
      setError((e as Error).message);
    }
  }
  function stop() {
    abortRef.current?.abort();
  }
  async function run() {
    if (lock.current || !rows.length) return;
    lock.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    try {
      for (const row of rows) {
        if (controller.signal.aborted) break;
        const key = row.datasetId + ":" + row.externalId;
        if (results[key] && results[key].status !== "error") continue;
        try {
          const response = await fetch("/api/archive/table-import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(row),
            signal: controller.signal,
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "导入未完成");
          setResults((r) => ({ ...r, [key]: { status: data.outcome, id: data.id } }));
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") break;
          setResults((r) => ({ ...r, [key]: { status: "error", error: (e as Error).message } }));
        }
      }
    } finally {
      abortRef.current = null;
      lock.current = false;
      setBusy(false);
    }
  }
  const vals = Object.values(results);
  const createdCount = vals.filter((r) => r.status === "created").length;
  const existingCount = vals.filter((r) => r.status === "existing").length;
  const errorCount = vals.filter((r) => r.status === "error").length;
  const done = createdCount + existingCount;
  return (
    <main className={s.page}>
      <Link href="/admin">← 管理后台</Link>
      <h1>案例批量入柜</h1>
      <p>
        将整理后的表格导入包保存到共享案例库。原图、来源、待核信息和表格分析会一起保留，事实仍需逐条确认。
      </p>
      <label className={s.upload}>
        选择导入包
        <input
          aria-label="选择案例导入包"
          type="file"
          accept="application/json,.json"
          disabled={busy}
          onChange={(e) => void load(e.target.files?.[0])}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {!!rows.length && (
        <>
          <div className={s.overview}>
            <strong>
              {rows.length} 条案例 · {new Set(rows.map((r) => r.brand)).size} 个品牌 ·{" "}
              {rows.reduce((n, r) => n + r.images.length, 0)} 张图片
            </strong>
            <p>
              {rows[0].batchLabel} · 缺少完整开始日期 {rows.filter((r) => !r.start).length}{" "}
              条，将保留日期空缺。
            </p>
            <p>重复导入会跳过已有记录；内容不同的同编号记录会提示复核，不覆盖原案卷。</p>
          </div>
          <div className={s.actions}>
            <button disabled={busy || done === rows.length} onClick={() => void run()}>
              {busy ? "正在逐条入柜…" : done ? "重试未完成的案例" : "开始批量入柜"}
            </button>
            {busy && (
              <button type="button" onClick={stop}>
                停止后续导入
              </button>
            )}
            <Link href="/">查看档案柜 →</Link>
          </div>
          <p role="status" aria-live="polite">
            已完成 {done} / {rows.length}（新增 {createdCount} · 已存在 {existingCount}
            {errorCount ? ` · 失败 ${errorCount}` : ""}）{done === rows.length ? " · 全部完成" : ""}
          </p>
          <div className={s.table}>
            <table>
              <thead>
                <tr>
                  <th>编号 / 品牌</th>
                  <th>案例</th>
                  <th>表格标记</th>
                  <th>导入结果</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const key = row.datasetId + ":" + row.externalId;
                  const r = results[key];
                  return (
                    <tr key={key}>
                      <td>
                        {row.externalId}
                        <br />
                        {row.brand}
                      </td>
                      <td>{row.title}</td>
                      <td>{row.status}</td>
                      <td>
                        {r?.id ? (
                          <Link href={`/c/${r.id}`} target="_blank" rel="noopener noreferrer">
                            {r.status === "existing" ? "已存在 · 查看 ↗" : "已入柜 · 查看 ↗"}
                          </Link>
                        ) : (
                          r?.error || "待导入"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}

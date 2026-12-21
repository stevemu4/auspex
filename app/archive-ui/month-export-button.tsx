"use client";
import { useEffect, useRef, useState } from "react";
import type { CaseRecord, CaseSummary } from "../../lib/archive/domain";
import {
  MAX_EXPORT_CASES,
  selectMonthCases,
  type MonthExportScope,
} from "../../lib/archive/month-export";
import s from "./month-export-button.module.css";

async function checkedFetch(url: string, signal: AbortSignal) {
  const r = await fetch(url, { credentials: "same-origin", cache: "no-store", signal });
  if (r.status === 401 || r.status === 403)
    throw Error("登录已失效或没有访问权限，请重新登录后导出");
  return r;
}
export function MonthExportButton({
  cases,
  scope,
  compact = false,
}: {
  cases: CaseSummary[];
  scope: MonthExportScope;
  compact?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [download, setDownload] = useState<{ url: string; name: string } | null>(null);
  const active = useRef<AbortController | null>(null),
    downloadUrl = useRef("");
  useEffect(
    () => () => {
      active.current?.abort();
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current);
    },
    [],
  );
  async function run() {
    if (active.current) return;
    const abort = new AbortController();
    active.current = abort;
    setBusy(true);
    setMessage("读取本月活动…");
    setDownload(null);
    if (downloadUrl.current) {
      URL.revokeObjectURL(downloadUrl.current);
      downloadUrl.current = "";
    }
    try {
      const selected = selectMonthCases(cases, scope);
      if (!selected.length) throw Error("当前月份和筛选条件下没有可导出的活动");
      if (selected.length > MAX_EXPORT_CASES) throw Error("本月活动较多，请按品牌分批导出");
      const records: CaseRecord[] = [];
      // Read only through the existing authenticated routes, never public/external image URLs.
      for (let i = 0; i < selected.length; i += 3) {
        abort.signal.throwIfAborted();
        setMessage(`读取活动 ${Math.min(i + 3, selected.length)} / ${selected.length}`);
        const rows = await Promise.all(
          selected.slice(i, i + 3).map(async (c) => {
            const r = await checkedFetch(
              `/api/archive/cases/${encodeURIComponent(c.id)}`,
              abort.signal,
            );
            if (!r.ok) throw Error("部分活动读取失败，请稍后重试");
            return r.json() as Promise<CaseRecord>;
          }),
        );
        records.push(...rows);
      }
      const fresh = selectMonthCases(records, scope);
      if (fresh.length !== selected.length) throw Error("活动资料已变化，请刷新日历后重新导出");
      const { buildMonthWorkbook } = await import("../../lib/archive/month-export-workbook");
      const result = await buildMonthWorkbook(
        fresh,
        scope,
        async (record, e) => {
          let bitmap: ImageBitmap | undefined;
          try {
            const r = await checkedFetch(
              `/api/archive/cases/${encodeURIComponent(record.id)}/evidence/${encodeURIComponent(e.id)}?thumbnail=1`,
              abort.signal,
            );
            if (!r.ok) return null;
            if (Number(r.headers.get("content-length")) > 15 * 1024 * 1024) return null;
            const blob = await r.blob();
            if (blob.size > 15 * 1024 * 1024) return null;
            bitmap = await createImageBitmap(blob);
            if (bitmap.width * bitmap.height > 50_000_000) return null;
            const ratio = Math.min(800 / bitmap.width, 1000 / bitmap.height, 1),
              canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
            canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
            const ctx = canvas.getContext("2d");
            if (!ctx) return null;
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            return {
              dataUrl: canvas.toDataURL("image/jpeg", 0.84),
              width: canvas.width,
              height: canvas.height,
            };
          } catch (error) {
            if (
              abort.signal.aborted ||
              (error instanceof Error && error.message.includes("访问权限"))
            )
              throw error;
            return null;
          } finally {
            bitmap?.close();
          }
        },
        setMessage,
        abort.signal,
      );
      // Convert app-relative source links into URLs for the downloaded, offline workbook.
      const overview = result.workbook.getWorksheet("案例总览")!;
      fresh.forEach((record, index) => {
        const title = overview.getRow(index + 6).getCell(3);
        title.value = {
          text: title.text,
          hyperlink: new URL("/c/" + encodeURIComponent(record.id), window.location.origin).href,
        };
      });
      const gallery = result.workbook.getWorksheet("图片明细")!;
      gallery.eachRow((r, n) => {
        const c = r.getCell(7);
        if (n > 5 && typeof c.value === "string" && c.value.startsWith("/api/archive/"))
          c.value = {
            text: "打开案卷原图（需登录）",
            hyperlink: new URL(c.value, window.location.origin).href,
          };
      });
      abort.signal.throwIfAborted();
      setMessage("正在生成 Excel…");
      const bytes = await result.workbook.xlsx.writeBuffer();
      abort.signal.throwIfAborted();
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const name = `AUSPEX-${scope.month}-${scope.label.replace(/[\\/:*?"<>|]/g, "_").slice(0, 70)}.xlsx`;
      downloadUrl.current = url;
      setDownload({ url, name });
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setMessage(
        `已生成 ${fresh.length} 场活动、${result.embedded} 张图${result.failed ? `；${result.failed} 张加载失败，已在表内标记` : ""}`,
      );
    } catch (error) {
      setMessage(
        abort.signal.aborted
          ? "已取消导出"
          : error instanceof Error
            ? error.message
            : "导出失败，请稍后重试",
      );
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  const eligibleCount = selectMonthCases(cases, scope).length;
  const overLimit = eligibleCount > MAX_EXPORT_CASES;
  return (
    <div className={s.wrap} data-compact={compact || undefined}>
      <button
        type="button"
        className={s.export}
        disabled={busy || eligibleCount === 0 || overLimit}
        onClick={run}
        title={
          eligibleCount === 0
            ? `${scope.month} 在当前筛选下暂无可导出活动`
            : overLimit
              ? `本月符合条件的活动超过 ${MAX_EXPORT_CASES} 场，请先按品牌筛选后导出`
              : `导出 ${scope.month} 整月（${eligibleCount} 场），沿用当前筛选并内嵌缩略图`
        }
      >
        {busy
          ? "正在导出…"
          : eligibleCount === 0
            ? "本月暂无可导出活动"
            : overLimit
              ? `活动过多（${eligibleCount} 场），请先筛品牌`
              : `导出本月 Excel（${eligibleCount} 场）`}
      </button>
      {busy && (
        <button type="button" className={s.cancel} onClick={() => active.current?.abort()}>
          取消
        </button>
      )}
      {!compact && eligibleCount > 0 && !overLimit && (
        <span className={s.scope}>沿用当前筛选 · 整月 · 含图片</span>
      )}
      {message && (
        <div className={s.status} role="status">
          <span>
            {message}
            {download && (
              <>
                {" "}
                ·{" "}
                <a href={download.url} download={download.name}>
                  重新下载
                </a>
              </>
            )}
          </span>
          {!busy && (
            <button
              type="button"
              className={s.dismiss}
              aria-label="关闭导出提示"
              onClick={() => setMessage("")}
            >
              ×
            </button>
          )}
        </div>
      )}
    </div>
  );
}

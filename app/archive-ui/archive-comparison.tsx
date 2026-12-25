"use client";
import { meetingBrief } from "./week-panel";
import { ResearchNotes } from "./research-notes";
import { discussionKey } from "../../lib/archive/discussion";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CaseSummary } from "../../lib/archive/domain";
import type { Index } from "./archive-app";
import { Sparkles, Copy, Check } from "lucide-react";
import type { CompareSynthesis } from "../../lib/intelligence/engine";
import hub from "./intelligence-hub.module.css";
import s from "./archive.module.css";

const stageNames = ["速记", "证据", "反推", "回验"];
const cn = (...names: string[]) =>
  names
    .map((name) => s[name])
    .filter(Boolean)
    .join(" ");

function download(name: string, text: string) {
  const a = document.createElement("a");
  const u = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

export function CompareView({
  index,
  select,
  saving,
}: {
  index: Index;
  select: (id: string) => void;
  saving: boolean;
}) {
  const [differencesRequested, setDiffOnly] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(12);
  const [copied, setCopied] = useState(false);
  const [removed, setRemoved] = useState<CaseSummary | null>(null);
  const [lastResult, setSynthesis] = useState<CompareSynthesis | null>(null);
  const [synthBusy, setSynthBusy] = useState(false);
  const [copiedSynth, setCopiedSynth] = useState(false);
  const undoTimer = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (undoTimer.current) window.clearTimeout(undoTimer.current);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const rows = index.preferences.compare
    .map((id) => index.cases.find((c) => c.id === id))
    .filter((c): c is CaseSummary => !!c);

  const [failed, setFailed] = useState(false);
  const synthesis =
    lastResult?.citations.map((c) => c.id).join("|") === rows.map((c) => c.id).join("|")
      ? lastResult
      : null;
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (index.options ?? index.cases).filter((item) => {
    const label = [item.brandName, item.title].join(" ").toLocaleLowerCase();
    return words.every((word) => label.includes(word));
  });
  const canUndo = removed && rows.length < 3 && !rows.some((item) => item.id === removed.id);

  const fields: [string, (c: CaseSummary) => string][] = [
    ["品牌", (c) => c.brandName],
    ["类型", (c) => c.type],
    ["日期", (c) => (c.start ? (c.end ? `${c.start} → ${c.end}` : c.start) : "日期待核")],
    ["IP", (c) => c.ip?.name || "未记录"],
    ["机制", (c) => c.mechanic || "未记录"],
    ["门槛", (c) => c.threshold || "未记录"],
    ["周边", (c) => c.merch.join("、") || "未记录"],
    ["平台", (c) => c.platforms.join("、") || "未记录"],
    ["完整度", (c) => `${stageNames[c.stage]} / ${c.evidenceCount} 份证据`],
  ];

  const escape = (v: string) => v.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const diffOnly = rows.length >= 2 && differencesRequested;
  const differences = fields.filter(([, get]) => new Set(rows.map(get)).size > 1);
  const visibleFields = diffOnly ? differences : fields;
  const markdown = `${rows.map((c) => `[${escape(c.title)} · v${c.version}](${typeof window === "undefined" ? "" : window.location.origin}/c/${encodeURIComponent(c.id)})`).join(" · ")}\n\n| 字段 | ${rows.map((c) => escape(c.title)).join(" | ")} |\n| --- | ${rows.map(() => "---").join(" | ")} |\n${visibleFields.map(([label, get]) => `| ${label} | ${rows.map((c) => escape(get(c))).join(" | ")} |`).join("\n")}`;

  async function copyTable() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      download("AUSPEX-案卷对比.md", markdown);
    }
  }

  function removeCase(item: CaseSummary) {
    if (rows.length === 2) setDiffOnly(false);
    select(item.id);
    setRemoved(item);
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setRemoved(null), 5000);
  }

  return (
    <>
      <div className={s.eyebrow}>CASE COMPARISON</div>
      <div className={s.head}>
        <h1>对比台</h1>
        {rows.length === 3 && (
          <button type="button" className={hub.primaryBtn} onClick={() => meetingBrief(rows)}>
            导出周会参考包
          </button>
        )}
        {rows.length >= 2 && (
          <button
            type="button"
            className={hub.primaryBtn}
            disabled={synthBusy}
            onClick={async () => {
              setSynthBusy(true);
              setSynthesis(null);
              setFailed(false);
              try {
                const res = await fetch("/api/intelligence", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "compare",
                    caseIds: rows.map((r) => r.id),
                  }),
                });
                if (!res.ok) throw Error();
                setSynthesis(await res.json());
              } catch {
                setFailed(true);
              } finally {
                setSynthBusy(false);
              }
            }}
          >
            <Sparkles size={14} /> {synthBusy ? "正在拆解差异…" : "生成对比摘要"}
          </button>
        )}
        {rows.length >= 2 && (
          <ResearchNotes key={discussionKey(rows)} rows={rows} saving={saving} />
        )}
        <span className={cn("muted", "tabular")}>
          {rows.length} / 3 份案卷 · {saving ? "正在保存选择…" : "选择跨设备保存"}
        </span>
      </div>
      {failed && <p role="alert">对比未完成，请核对所选案卷并重试。</p>}
      {synthesis && rows.length >= 2 && (
        <section className={hub.reportCard} aria-label="竞品自动深度对比结论">
          <div className={hub.reportHead}>
            <div>
              <h2>竞品自动深度对比结论</h2>
              <small className={s.muted}>{synthesis.summary}</small>
            </div>
            <button
              type="button"
              className={hub.secondaryBtn}
              onClick={() => {
                navigator.clipboard?.writeText(synthesis.markdown).then(() => {
                  setCopiedSynth(true);
                  setTimeout(() => setCopiedSynth(false), 1800);
                });
              }}
            >
              {copiedSynth ? <Check size={13} /> : <Copy size={13} />}
              {copiedSynth ? "已复制会议纪要" : "复制对比纪要"}
            </button>
          </div>
          <div className={hub.findingList}>
            {synthesis.findings.map((f, idx) => (
              <div key={idx} className={hub.findingItem} data-layer={f.layer}>
                <div className={hub.findingBadges}>
                  <span className={hub.layerPill}>
                    {f.layer}
                    {f.confidence ? ` · ${f.confidence}` : ""}
                  </span>
                  {f.citations.map((code) => (
                    <span key={code} className={hub.engineTag}>
                      出处 [{code}]
                    </span>
                  ))}
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>{f.text}</p>
                {f.verifyMetric && (
                  <small style={{ color: "var(--ui-muted)" }}>待验证指标：{f.verifyMetric}</small>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {canUndo && removed && (
        <p className={cn("status", "undoBar")} role="status">
          已移出「{removed.title}」
          <button
            type="button"
            className={s.textbtn}
            onClick={() => {
              select(removed.id);
              setRemoved(null);
            }}
          >
            撤销
          </button>
        </p>
      )}
      {rows.length >= 2 && (
        <button
          type="button"
          aria-controls="comparison-options"
          aria-expanded={expanded}
          className={s.pickerToggle}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "收起选择区 ↑" : "调整对比案卷 ↓"}
        </button>
      )}
      <section
        id="comparison-options"
        className={cn("comparePicker", rows.length >= 2 && !expanded ? "compactPicker" : "")}
        aria-labelledby="compare-select"
      >
        <div className={s.pickerHead}>
          <div>
            <h2 id="compare-select">选择案卷</h2>
            <p aria-live="polite">
              {rows.length === 3
                ? "已选满 3 份，取消一份即可替换。"
                : rows.length === 1
                  ? "再选 1 份即可并排对比。"
                  : rows.length === 2
                    ? "已生成对比表，还可再选 1 份。"
                    : "勾选 2 至 3 份案卷，即可并排对比。"}
            </p>
          </div>
          <input
            type="search"
            aria-label="按品牌或活动名搜索案卷"
            placeholder="搜索品牌或活动名"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(12);
            }}
          />
        </div>
        <div className={s.pickerList}>
          {matches.slice(0, limit).map((item) => {
            const checked = index.preferences.compare.includes(item.id);
            return (
              <label key={item.id} className={s.pickerRow}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && index.preferences.compare.length >= 3}
                  onChange={() => {
                    setRemoved(null);
                    select(item.id);
                  }}
                />
                <span>
                  <small>
                    {item.brandName} · {item.start || "日期待补"}
                  </small>
                  <strong>{item.title}</strong>
                </span>
              </label>
            );
          })}
          {!matches.length && (
            <p>
              {query.trim() ? "没有匹配的案卷，试试其他品牌或活动名。" : "档案柜里还没有可选案卷。"}
            </p>
          )}
          {matches.length > limit && (
            <button type="button" className={s.textbtn} onClick={() => setLimit((n) => n + 24)}>
              显示更多案卷（还有 {matches.length - limit} 份）
            </button>
          )}
        </div>
        {rows.length > 0 && (
          <div className={s.pickerSelected}>
            {rows.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-label={`取消选择：${item.brandName} · ${item.title}`}
                onClick={() => removeCase(item)}
              >
                {item.brandName} · {item.title} <span aria-hidden="true">×</span>
              </button>
            ))}
            {rows.length >= 2 && <a href="#compare-result">查看对比 ↓</a>}
          </div>
        )}
      </section>
      {rows.length >= 2 && (
        <>
          <div className={s.matrixBar}>
            <div className={s.delta}>
              <b>{differences.length} 项差异</b>
              <span>{differences.map(([label]) => label).join(" · ") || "当前字段一致"}</span>
            </div>
            <div className={s.actions}>
              <button type="button" className={cn("btn", "ghost")} onClick={() => void copyTable()}>
                {copied
                  ? "已复制 Markdown ✓"
                  : diffOnly
                    ? "复制 Markdown（仅差异项）"
                    : "复制 Markdown 表格"}
              </button>
              <button
                type="button"
                className={cn("btn", "ghost")}
                onClick={() => download("AUSPEX-案卷对比.md", markdown)}
              >
                下载 .md
              </button>
              {rows.length >= 2 && (
                <button
                  type="button"
                  className={cn("btn", "ghost")}
                  aria-pressed={diffOnly}
                  onClick={() => setDiffOnly((v) => !v)}
                >
                  {diffOnly ? "显示全部维度" : "只看差异项"}
                </button>
              )}
            </div>
          </div>
          {diffOnly && rows.length >= 2 && visibleFields.length === 0 && (
            <p className={s.status}>这几份案卷在各比较维度上完全一致。</p>
          )}
          <div id="compare-result" className={s.tableWrap} tabIndex={-1}>
            <table>
              <thead>
                <tr>
                  <th>比较维度</th>
                  {rows.map((c) => (
                    <th key={c.id}>
                      <small className={s.columnBrand}>
                        {c.brandName} · v{c.version}
                      </small>
                      <Link href={"/c/" + encodeURIComponent(c.id)}>{c.title}</Link>
                      <div>
                        <button type="button" className={s.textbtn} onClick={() => removeCase(c)}>
                          移除
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleFields.map(([label, get]) => (
                  <tr key={label}>
                    <th scope="row">
                      {label}
                      {differences.some(([name]) => name === label) && (
                        <small className={s.deltaMark}>差异</small>
                      )}
                    </th>
                    {rows.map((c) => (
                      <td
                        className={new Set(rows.map(get)).size > 1 ? s.diff : undefined}
                        key={c.id}
                      >
                        {get(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

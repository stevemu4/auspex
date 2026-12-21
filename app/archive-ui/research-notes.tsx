"use client";
import { useRef, useState } from "react";
import { ArrowUpRight, Download, NotebookPen, X } from "lucide-react";
import { api } from "./archive-api";
import type { CaseRecord, CaseSummary } from "../../lib/archive/domain";
import {
  roles,
  excerpt,
  discussionText,
  discussionKey,
  type Citation,
} from "../../lib/archive/discussion";
import s from "./research-notes.module.css";
export function ResearchNotes({ rows, saving }: { rows: CaseSummary[]; saving: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [notes, setNotes] = useState(["", "", "", ""]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(false);
  async function load() {
    if (citations.length || loading) return;
    setLoading(true);
    setMessage("");
    try {
      const records = await Promise.all(
        rows.map((r) => api<CaseRecord>("/api/archive/cases/" + encodeURIComponent(r.id))),
      );
      if (
        discussionKey(records) !== discussionKey(rows) ||
        records.some((r) => r.evidence.some((e) => e.caseId !== r.id))
      ) {
        setMessage("案卷版本有变化，请刷新对比台后再核对。");
        return;
      }
      setCitations(records.map((record) => ({ record, role: "待核", source: 0 })));
    } catch {
      setMessage("未能读取全部案卷，请重试或核对访问权限。");
    } finally {
      setLoading(false);
    }
  }
  function update(i: number, change: Partial<Pick<Citation, "source" | "role">>) {
    setCitations((old) => old.map((v, j) => (j === i ? { ...v, ...change } : v)));
  }
  function content() {
    return discussionText(rows, citations, notes, window.location.origin);
  }
  function download() {
    try {
      const a = document.createElement("a");
      const url = URL.createObjectURL(new Blob([content()], { type: "text/plain;charset=utf-8" }));
      a.href = url;
      a.download = "AUSPEX-研究摘录.txt";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      setMessage("材料或版本不一致，请刷新核对。");
    }
  }
  return (
    <>
      <button
        className={s.launch}
        type="button"
        disabled={saving}
        onClick={() => {
          ref.current?.showModal();
          void load();
        }}
      >
        <NotebookPen size={16} />
        整理研究摘录
      </button>
      <dialog className={s.sheet} aria-label="研究摘录" ref={ref}>
        <header>
          <div>
            <small>RESEARCH NOTES</small>
            <h2>研究摘录</h2>
          </div>
          <button aria-label="关闭研究摘录" onClick={() => ref.current?.close()}>
            <X size={20} />
          </button>
        </header>
        <p>仅在当前页暂存，换组、刷新或离开会清空。请先下载留存。</p>
        {loading && <p role="status">正在核对案卷版本…</p>}
        {message && (
          <p role="alert">
            {message} <button onClick={() => void load()}>重新读取</button>
          </p>
        )}
        {!!citations.length && (
          <>
            {preview ? (
              <pre>{content()}</pre>
            ) : (
              <>
                <label>
                  研究问题
                  <input
                    value={notes[0]}
                    onChange={(e) => setNotes([e.target.value, ...notes.slice(1)])}
                    placeholder="这些活动的参与门槛有何不同？"
                  />
                </label>
                <div className={s.columns}>
                  {citations.map(({ record: r, role, source }, i) => (
                    <article key={r.id}>
                      <small>
                        {r.brandName} · v{r.version}
                      </small>
                      <a
                        href={"/c/" + encodeURIComponent(r.id) + "/research"}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {r.title} <ArrowUpRight size={14} />
                      </a>
                      <p>
                        {r.mechanic || "机制待核"}　·　{r.threshold || "门槛待核"}
                      </p>
                      {r.evidence.length ? (
                        <>
                          <label>
                            引用材料
                            <select
                              value={source}
                              onChange={(e) =>
                                update(i, { source: Number(e.target.value), role: "待核" })
                              }
                            >
                              {r.evidence.map((e, j) => (
                                <option key={e.id} value={j}>
                                  {j + 1} · {e.source} {e.observedAt}
                                </option>
                              ))}
                            </select>
                          </label>
                          <blockquote>{excerpt(r, source)}</blockquote>
                        </>
                      ) : (
                        <p>未附原始材料，保留待核。</p>
                      )}
                      <label>
                        在本次研究中
                        <select
                          value={role}
                          disabled={!r.evidence.length}
                          onChange={(e) => update(i, { role: e.target.value as Citation["role"] })}
                        >
                          {roles.map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                    </article>
                  ))}
                </div>
                <div className={s.columns}>
                  {["研究判断（待验证）", "适用条件与反例", "下一步验证"].map((title, i) => (
                    <label key={title}>
                      {title}
                      <textarea
                        rows={3}
                        value={notes[i + 1]}
                        onChange={(e) =>
                          setNotes(notes.map((n, j) => (j === i + 1 ? e.target.value : n)))
                        }
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
            <footer>
              <button onClick={() => setPreview(!preview)}>
                {preview ? "返回编辑" : "预览摘录"}
              </button>
              <button onClick={download}>
                <Download size={15} /> 下载摘录
              </button>
            </footer>
          </>
        )}
      </dialog>
    </>
  );
}

"use client";
import { useEffect, useRef, useState } from "react";
import type { CaseSummary } from "../lib/archive/domain";
import { caseTypes } from "../lib/archive/domain";
export async function savePlanToCase(
  historyId: string,
  caseId: string,
  evidenceFingerprint?: string,
) {
  const r = await fetch("/api/archive/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ historyId, caseId, evidenceFingerprint }),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "归档未完成");
  return data as { caseId: string; title: string };
}
export function PlanArchiveDialog({
  entry,
  onClose,
  onSaved,
}: {
  entry: { id: string; brand: string; campaignName: string };
  onClose: () => void;
  onSaved: (value: { caseId: string; title: string }) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [cases, setCases] = useState<CaseSummary[]>([]),
    [target, setTarget] = useState(""),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    let active = true;
    fetch("/api/archive/index", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        return d;
      })
      .then((d) => {
        if (active) {
          const list = (d.cases || []) as CaseSummary[];
          setCases(list);
          const norm = (s: string) => s.trim().toLowerCase();
          const match = list.find(
            (c) =>
              norm(c.brandName) === norm(entry.brand) &&
              (norm(c.title) === norm(entry.campaignName) ||
                norm(entry.campaignName).includes(norm(c.title)) ||
                norm(c.title).includes(norm(entry.campaignName))),
          );
          if (match) setTarget(match.id);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [entry.brand, entry.campaignName]);
  return (
    <dialog
      ref={ref}
      className="plan-archive-dialog"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current && !busy) onClose();
      }}
      aria-labelledby="plan-archive-title"
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const fd = new FormData(e.currentTarget);
            const body = target
              ? { historyId: entry.id, caseId: target }
              : {
                  historyId: entry.id,
                  newCase: {
                    category: fd.get("category"),
                    type: fd.get("type"),
                    start: fd.get("start"),
                    dateBasis: fd.get("dateBasis"),
                  },
                };
            const r = await fetch("/api/archive/plans", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || "归档未完成");
            onSaved(data);
          } catch (e) {
            setError(e instanceof Error ? e.message : "归档未完成");
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <div>
            <small>方案归档</small>
            <h2 id="plan-archive-title">把方案放回案卷</h2>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="关闭归档">
            ×
          </button>
        </header>
        <p>
          {entry.brand} · {entry.campaignName}
        </p>
        <label>
          归入案卷
          <select
            value={target}
            disabled={!loaded || busy}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">新建案卷</option>
            {cases.map((c) => {
              const already = c.briefs?.some((p) => p.id === entry.id);
              return (
                <option key={c.id} value={c.id} disabled={already}>
                  {c.brandName} · {c.title}
                  {already ? "（已归档）" : ""}
                </option>
              );
            })}
          </select>
        </label>
        {!target && (
          <>
            <input type="hidden" name="category" value="其他" />
            <div className="archive-form-pair">
              <label>
                活动类型
                <select name="type">
                  {caseTypes.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label>
                日期依据
                <select name="dateBasis">
                  <option>官宣</option>
                  <option>首见</option>
                  <option>推算</option>
                </select>
              </label>
            </div>
            <div className="archive-form-pair">
              <label>
                案卷日期
                <input type="date" name="start" required />
              </label>
            </div>
            <p className="archive-note">
              请填写有依据的日期。原输入和方案完整保存；方案中的推断不会自动成为已确认事实。
            </p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button className="btn-primary" disabled={busy || !loaded} type="submit">
            {busy ? "正在归档…" : "确认归档"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

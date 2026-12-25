"use client";
import { useState } from "react";
import { caseTypes, type CaseRecord, type Brand } from "../../lib/archive/domain";
import { api, connectionMessage } from "./archive-api";
import s from "./cycle.module.css";
export function CaseTools({ record: c }: { record: CaseRecord }) {
  const [open, show] = useState(false),
    [brands, list] = useState<Brand[]>([]),
    [busy, wait] = useState(false),
    [err, error] = useState(""),
    [latest, conflict] = useState<CaseRecord>();
  const path = "/api/archive/cases/" + c.id;
  async function send(action: string, form?: FormData) {
    wait(true);
    error("");
    try {
      await api(path + "/" + action, {
        ...Object.fromEntries(form || []),
        version: c.version,
        requestId: crypto.randomUUID(),
      });
      if (action === "withdraw") location.assign("/");
      else location.reload();
    } catch (e) {
      error(connectionMessage(e));
      wait(false);
      if ((e as { code?: string }).code === "VERSION_CONFLICT")
        conflict(await api<CaseRecord>(path).catch(() => undefined));
    }
  }
  return (
    <div className={s.tools}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          show(!open);
          if (!open)
            api<Brand[]>("/api/archive/correction-brands")
              .then(list)
              .catch((e) => error(connectionMessage(e)));
        }}
      >
        {open ? "收起纠错" : "案卷纠错"}
      </button>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send("correct", new FormData(e.currentTarget));
          }}
        >
          <label>
            名称
            <input name="title" defaultValue={c.title} maxLength={160} required />
          </label>
          <label>
            品牌
            <select name="brandId" defaultValue={c.brandId} required key={brands.length}>
              <option value={c.brandId}>{c.brandName}</option>
              {brands
                .filter((b) => b.id !== c.brandId)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            类型
            <select name="type" defaultValue={c.type}>
              {caseTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            开始日期
            <input type="date" name="start" defaultValue={c.start} required={!!c.start} />
          </label>
          <label>
            结束日期
            <input type="date" name="end" defaultValue={c.end} />
          </label>
          <p>未知结束日请留空。改期后标为待核实，原判断保留并提示复核。</p>
          <button disabled={busy || !!latest}>保存更正</button>
          <button
            type="button"
            disabled={busy || !!latest}
            onClick={() => {
              if (confirm("将从档案柜和检索中移除，可在首页恢复。确认作废？"))
                void send("withdraw");
            }}
          >
            作废案卷
          </button>
          {err && <p role="alert">{err}</p>}
          {latest && (
            <p>
              当前版本 · {latest.title} / {latest.brandName} / {latest.type} / {latest.start} —{" "}
              {latest.end || "未定"}。本次填写仍保留，请复制后重新打开核对。
              <a href={location.href}>重新打开</a>
            </p>
          )}
        </form>
      )}
    </div>
  );
}
type Pending = {
  drafts: { id: string; title: string }[];
  withdrawn: Pick<CaseRecord, "id" | "title" | "version">[];
};
export function PendingWork({ resume }: { resume: (id: string) => void }) {
  const [items, set] = useState<Pending>(),
    [err, error] = useState("");
  return (
    <details
      className={s.tools}
      onToggle={(e) => {
        if (e.currentTarget.open) {
          error("");
          api<Pending>("/api/archive/pending")
            .then(set)
            .catch((e) => error(connectionMessage(e)));
        }
      }}
    >
      <summary>继续草稿 · 恢复作废案卷</summary>
      {items?.drafts.map((d) => (
        <button key={d.id} onClick={() => resume(d.id)}>
          继续填写 · {d.title || "未命名草稿"}
        </button>
      ))}
      {items?.withdrawn.map((c) => (
        <button
          key={c.id}
          onClick={() => {
            if (confirm("恢复这份案卷？"))
              api("/api/archive/cases/" + c.id + "/restore", {
                version: c.version,
                requestId: crypto.randomUUID(),
              })
                .then(() => location.reload())
                .catch((e) => error(connectionMessage(e)));
          }}
        >
          恢复 · {c.title}
        </button>
      ))}
      {err ? (
        <p role="alert">{err}</p>
      ) : !items ? (
        "读取中…"
      ) : !items.drafts.length && !items.withdrawn.length ? (
        "暂无未完成的草稿或已作废案卷"
      ) : null}
    </details>
  );
}

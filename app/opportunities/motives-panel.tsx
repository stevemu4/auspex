"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  filterMotiveEntries,
  getMotiveEntries,
  motiveStatuses,
  motiveTopics,
  motiveValidationError,
  type MotiveEntry,
  type MotiveFields,
  type VisibleMotiveCase,
} from "../../lib/opportunities/motives-data";
import { useSharedEntries } from "./shared-entries";
import styles from "./motives-panel.module.css";

export type MotivesPanelProps = {
  records: readonly MotiveEntry[];
  campaigns?: { id: string; name: string }[];
  visibleCases?: readonly VisibleMotiveCase[];
  canEdit?: boolean;
};
const blank: MotiveFields = {
  title: "",
  brand: "",
  topic: "主动换鸭",
  status: "行为观察",
  fact: "",
  interpretation: "",
  sourceTitle: "",
  sourceUrl: "",
  sourceDate: "",
  caseId: "",
};
const textInputs = [
  { key: "title", label: "记录标题", limit: 100 },
  { key: "brand", label: "品牌", limit: 80 },
  { key: "fact", label: "来源记载的事实或受访者说法", limit: 1000, large: true },
  { key: "interpretation", label: "待验证的策划假设", limit: 800, large: true },
  { key: "sourceTitle", label: "来源名称", limit: 160 },
  { key: "sourceDate", label: "来源发布日期", limit: 10, type: "date" },
  { key: "sourceUrl", label: "来源原文网址", limit: 2048, type: "url" },
] as const;

function MotiveForm({
  initial,
  existing,
  cases,
  campaigns,
  onSave,
  onCancel,
}: {
  initial: MotiveFields;
  existing: boolean;
  cases: readonly VisibleMotiveCase[];
  campaigns: { id: string; name: string }[];
  onSave: (fields: MotiveFields) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const formHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    formHeading.current?.focus();
  }, []);
  const change = (key: keyof MotiveFields, value: string) =>
    setValues((prev) => ({ ...prev, [key]: value }));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, value.trim()]),
    );
    const invalid = motiveValidationError(fields);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError("");
    setBusy(true);
    try {
      await onSave(fields as MotiveFields);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，请稍后重试。");
      setBusy(false);
    }
  }
  return (
    <form className={styles.form} onSubmit={submit}>
      <h3 ref={formHeading} tabIndex={-1}>
        {existing ? "更正复访记录" : "录入复访记录"}
      </h3>
      <fieldset disabled={busy} className={styles.fields}>
        <label>
          复访动机
          <select value={values.topic} onChange={(e) => change("topic", e.target.value)}>
            {motiveTopics.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          证据类型
          <select value={values.status} onChange={(e) => change("status", e.target.value)}>
            {motiveStatuses.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        {textInputs.map((input) => (
          <label
            key={input.key}
            className={"large" in input || input.key === "sourceUrl" ? styles.wide : undefined}
          >
            {input.label}
            {"large" in input ? (
              <textarea
                required
                rows={3}
                maxLength={input.limit}
                value={values[input.key]}
                onChange={(e) => change(input.key, e.target.value)}
              />
            ) : (
              <input
                required
                maxLength={input.limit}
                type={"type" in input ? input.type : "text"}
                value={values[input.key]}
                onChange={(e) => change(input.key, e.target.value)}
              />
            )}
          </label>
        ))}
        <label>
          关联林里项目
          <select
            value={values.campaignId || ""}
            onChange={(e) => change("campaignId", e.target.value)}
          >
            <option value="">未关联</option>
            {campaigns.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {cases.length > 0 && (
          <label className={styles.wide}>
            关联案卷（可选）
            <select value={values.caseId ?? ""} onChange={(e) => change("caseId", e.target.value)}>
              <option value="">独立来源</option>
              {cases.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </fieldset>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="submit" disabled={busy} className={styles.primary}>
          {busy ? "正在保存…" : "保存记录"}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={styles.button}>
          取消
        </button>
      </div>
    </form>
  );
}

export default function MotivesPanel({
  records,
  visibleCases = [],
  campaigns = [],
  canEdit = false,
}: MotivesPanelProps) {
  const { rows, save } = useSharedEntries("motives");
  const [topic, setTopic] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<{
    id: string;
    existing: boolean;
    fields: MotiveFields;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const entries = getMotiveEntries(records, rows, visibleCases);
  const filtered = filterMotiveEntries(entries, topic, status, query);
  const active = Boolean(topic || status || query);
  const reset = () => {
    setTopic("");
    setStatus("");
    setQuery("");
  };
  function edit(entry?: MotiveEntry) {
    setNotice("");
    setEditor(
      entry
        ? {
            id: entry.id,
            existing: true,
            fields: { ...entry.fields, caseId: entry.linkedCase?.id ?? "" },
          }
        : { id: crypto.randomUUID(), existing: false, fields: { ...blank } },
    );
  }
  function close() {
    setEditor(null);
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  }
  const topicCount = (value: string) =>
    entries.filter((entry) => !value || entry.fields.topic === value).length;
  return (
    <section className={styles.panel} aria-label="消费者复访动机">
      <div className={styles.heading}>
        <div>
          <h2>消费者复访动机</h2>
          <p>从问货、换鸭到再次到店，查看哪些行为已经发生，哪些仍是参与意愿。</p>
        </div>
        {canEdit && (
          <button
            ref={addButton}
            type="button"
            className={styles.primary}
            onClick={() => edit()}
            disabled={Boolean(editor)}
          >
            录入记录
          </button>
        )}
      </div>
      {canEdit && editor && (
        <MotiveForm
          key={editor.id}
          initial={editor.fields}
          existing={editor.existing}
          cases={visibleCases}
          campaigns={campaigns}
          onCancel={close}
          onSave={async (fields) => {
            await save(editor.id, { ...fields });
            if (!editor.existing) reset();
            close();
            setNotice(`已保存「${fields.title}」。`);
          }}
        />
      )}
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}
      <div className={styles.topics} aria-label="按复访动机筛选" role="group">
        {["", ...motiveTopics].map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={topic === value}
            onClick={() => setTopic(value)}
          >
            {value || "全部动机"}
            <span>{topicCount(value)}</span>
          </button>
        ))}
      </div>
      <div className={styles.filters}>
        <label>
          证据类型
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">全部类型</option>
            {motiveStatuses.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          搜索记录
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="品牌、行为或来源"
          />
        </label>
        {active && (
          <button type="button" className={styles.button} onClick={reset}>
            清除筛选
          </button>
        )}
        <span className={styles.count} role="status">
          {filtered.length} 条记录
        </span>
      </div>
      {filtered.length > 0 ? (
        <div className={styles.cards}>
          {filtered.map((entry) => (
            <article key={entry.id} className={styles.card}>
              <div className={styles.meta}>
                <span className={styles.status} data-status={entry.fields.status}>
                  {entry.fields.status}
                </span>
                <span>
                  {entry.fields.brand} · {entry.fields.topic}
                </span>
                {entry.team && <span>团队记录</span>}
              </div>
              <h3>{entry.fields.title}</h3>
              <p className={styles.fact}>{entry.fields.fact}</p>
              <details className={styles.hypothesis}>
                <summary>策划假设与验证方法</summary>
                <p>{entry.fields.interpretation}</p>
              </details>
              <footer className={styles.footer}>
                <div>
                  <span>
                    来源发布于{" "}
                    <time dateTime={entry.fields.sourceDate}>{entry.fields.sourceDate}</time>
                  </span>
                  <a href={entry.fields.sourceUrl} target="_blank" rel="noreferrer">
                    {entry.fields.sourceTitle} ↗
                  </a>
                </div>
                <div className={styles.actions}>
                  {entry.linkedCase && (
                    <Link href={entry.linkedCase.href} title={entry.linkedCase.title}>
                      查看案卷
                    </Link>
                  )}
                  {entry.fields.campaignId && (
                    <Link
                      href={`/uplift?view=play&project=${encodeURIComponent(entry.fields.campaignId)}`}
                    >
                      关联项目 ↗
                    </Link>
                  )}
                  {canEdit && (
                    <button
                      className={styles.textButton}
                      type="button"
                      disabled={Boolean(editor)}
                      onClick={() => edit(entry)}
                      aria-label={`更正「${entry.fields.title}」`}
                    >
                      更正
                    </button>
                  )}
                </div>
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <p className={styles.empty}>
          {active ? "没有符合当前条件的记录。" : "当前可见案卷尚无复访记录。"}
        </p>
      )}
    </section>
  );
}

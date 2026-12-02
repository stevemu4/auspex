"use client";
import { useState, type FormEvent } from "react";
import type { Fields, Entry } from "../../lib/opportunities/entries";
import {
  metricUnits,
  windows,
  coverages,
  qualifiers,
  formatValue,
  compareMetrics,
} from "../../lib/opportunities/metrics";
import { useSharedEntries } from "./shared-entries";
import s from "./opportunities.module.css";
const fieldNames: Record<string, string> = {
  title: "项目名称",
  brand: "品牌",
  subject: "衡量对象",
  period: "项目期间",
  metric: "指标",
  value: "数值（按下方单位）",
  qualifier: "披露精度",
  window: "统计窗口",
  coverage: "覆盖类型",
  scope: "地域、门店或平台范围",
  baseline: "对照基准",
  discloser: "披露方",
  sourceTitle: "来源名称",
  sourceUrl: "来源链接",
  sourceDate: "披露日期",
  note: "口径备注",
};
const choices: Record<string, readonly string[]> = {
  metric: Object.keys(metricUnits),
  qualifier: qualifiers,
  window: windows,
  coverage: coverages,
};
function MetricForm({
  initial,
  close,
  save,
}: {
  initial: Entry;
  close: () => void;
  save: (id: string, fields: Fields) => Promise<void>;
}) {
  const [f, set] = useState<Fields>({
    metric: "产品销量",
    qualifier: "等于",
    window: "7 天",
    coverage: "活动门店",
    ...initial.fields,
  });
  const [error, setError] = useState(""),
    [busy, working] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    working(true);
    setError("");
    try {
      await save(initial.id, f);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      working(false);
    }
  }
  return (
    <form className={s.form} onSubmit={submit}>
      <h3>{initial.fields.title ? "编辑指标" : "添加指标"}</h3>
      <div className={s.formgrid}>
        {Object.entries(fieldNames).map(([k, label]) => (
          <label key={k}>
            {k === "value" ? `数值（${metricUnits[f.metric as keyof typeof metricUnits]}）` : label}
            {choices[k] ? (
              <select value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })}>
                {choices[k].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input
                type={
                  k === "sourceDate"
                    ? "date"
                    : k === "sourceUrl"
                      ? "url"
                      : k === "value"
                        ? "number"
                        : "text"
                }
                step={k === "value" ? "any" : undefined}
                value={f[k] ?? ""}
                required={
                  !["note", "baseline"].includes(k) ||
                  (k === "baseline" && f.metric.startsWith("GMV"))
                }
                maxLength={k === "sourceUrl" ? 2048 : 1500}
                placeholder={
                  k === "scope"
                    ? "例如：广州天河区 5 家参与门店"
                    : k === "period"
                      ? "例如：2026 年 12 月 1—7 日"
                      : undefined
                }
                onChange={(e) => set({ ...f, [k]: e.target.value })}
              />
            )}
          </label>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={s.actions}>
        <button disabled={busy}>{busy ? "正在保存…" : "保存指标"}</button>
        <button type="button" disabled={busy} onClick={close}>
          取消
        </button>
      </div>
    </form>
  );
}
function Measure({ row }: { row: Entry }) {
  const f = row.fields;
  return (
    <div className={s.readout}>
      <small>
        {f.metric} · {f.subject}
      </small>
      <strong>{formatValue(f)}</strong>
      <span>
        {f.title} · {f.window}
      </span>
      <span>{f.scope}</span>
    </div>
  );
}
export function ResultsPanel({ seed, canEdit }: { seed: Entry[]; canEdit: boolean }) {
  const { rows, save } = useSharedEntries("results");
  const all = [...new Map([...seed, ...rows].map((r) => [r.id, r])).values()];
  const [query, search] = useState(""),
    [type, filter] = useState(""),
    [editor, edit] = useState<Entry | null>(null),
    [left, L] = useState(""),
    [right, R] = useState("");
  const matches = all.filter(
    (r) =>
      (!type || r.fields.metric === type) &&
      [r.fields.brand, r.fields.title, r.fields.subject, r.fields.discloser, r.fields.scope]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const a = all.find((r) => r.id === left) ?? all[0],
    b = all.find((r) => r.id === right) ?? all.find((r) => r.id !== a?.id);
  const choice = (value: string | undefined, change: (s: string) => void, label: string) => (
    <label>
      {label}
      <select aria-label={label} value={value ?? ""} onChange={(e) => change(e.target.value)}>
        {all.map((r) => (
          <option key={r.id} value={r.id}>
            {r.fields.brand} · {r.fields.subject} · {r.fields.metric} · {r.fields.window}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className={s.metrics}>
      <div className={s.heading}>
        <div>
          <h2>玩法成效</h2>
          <p>把饮品销量、内容互动和门店表现放回各自的统计口径。</p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => edit({ id: crypto.randomUUID(), version: 0, fields: { brand: "林里" } })}
          >
            添加指标
          </button>
        )}
      </div>
      {editor && (
        <MetricForm key={editor.id} initial={editor} close={() => edit(null)} save={save} />
      )}
      {a && b && (
        <section className={s.comparison}>
          <h3>指标对照</h3>
          <div className={s.columns}>
            <div>
              {choice(a.id, L, "左侧指标")}
              <Measure row={a} />
            </div>
            <div>
              {choice(b.id, R, "右侧指标")}
              <Measure row={b} />
            </div>
          </div>
          <p aria-live="polite">
            {a.id === b.id
              ? "两侧选中了同一条记录，请选择另一项。"
              : compareMetrics(a.fields, b.fields)}
          </p>
        </section>
      )}
      <div className={s.toolbar}>
        <input
          type="search"
          aria-label="搜索成效指标"
          placeholder="搜索项目、品牌或衡量对象"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <label>
          指标类型{" "}
          <select value={type} onChange={(e) => filter(e.target.value)}>
            <option value="">全部指标</option>
            {Object.keys(metricUnits).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <span>{matches.length} 项指标</span>
      </div>
      <div className={s.metriclist}>
        {matches.map((r) => {
          const f = r.fields;
          return (
            <details key={r.id} className={s.metricrow}>
              <summary>
                <span>
                  <b>{f.subject}</b>
                  <small>
                    {f.brand} · {f.title}
                  </small>
                </span>
                <span>
                  {f.metric}
                  <small>{f.window}</small>
                </span>
                <strong>{formatValue(f)}</strong>
              </summary>
              <dl>
                {["period", "scope", "baseline", "discloser", "sourceDate", "note"]
                  .filter((k) => f[k])
                  .map((k) => (
                    <div key={k}>
                      <dt>{fieldNames[k]}</dt>
                      <dd>{f[k]}</dd>
                    </div>
                  ))}
              </dl>
              <div className={s.actions}>
                <a href={f.sourceUrl} target="_blank" rel="noreferrer">
                  {f.sourceTitle} ↗
                </a>
                {canEdit && <button onClick={() => edit(r)}>编辑指标</button>}
              </div>
            </details>
          );
        })}
      </div>
      {!matches.length && (
        <p className={s.empty}>
          {all.length ? "当前筛选没有匹配指标。" : "当前可见范围内尚无成效指标。"}
        </p>
      )}
    </section>
  );
}

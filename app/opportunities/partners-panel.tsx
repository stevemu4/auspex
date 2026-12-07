"use client";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  blankPartner,
  filterPartners,
  mergePartners,
  partnerError,
  partnerTypes,
  publicWebLink,
  type PartnerFields,
  type PartnerResource,
  type PartnerType,
} from "../../lib/opportunities/partners-model";
import { useSharedEntries } from "./shared-entries";
import s from "./partners-panel.module.css";

const entryFields: {
  key: Exclude<keyof PartnerFields, "type">;
  label: string;
  input?: "url" | "date";
  wide?: boolean;
  required?: boolean;
}[] = [
  { key: "name", label: "资源名称", required: true },
  { key: "organization", label: "对接机构" },
  { key: "aliases", label: "别名或检索词" },
  { key: "scope", label: "已核实的业务范围", wide: true },
  { key: "contactLabel", label: "商务入口名称" },
  { key: "contactUrl", label: "机构公开商务网页", input: "url" },
  { key: "latestCooperation", label: "近期饮品合作或行业活动（含时间）", wide: true },
  { key: "cooperationSource", label: "该次合作或活动的来源网页", input: "url" },
  { key: "rightsToConfirm", label: "待询权益及排他范围", wide: true },
  { key: "scheduleToConfirm", label: "待询档期", wide: true },
  { key: "sourceTitle", label: "档案来源标题", required: true },
  { key: "sourceUrl", label: "档案来源网页", input: "url", required: true },
  { key: "verifiedOn", label: "来源核对日期", input: "date" },
];
function LinkOut({ href, children }: { href: string; children: string }) {
  if (!publicWebLink(href)) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children} <span aria-hidden="true">↗</span>
    </a>
  );
}

function PartnerForm({
  initial,
  save,
  cancel,
}: {
  initial: PartnerFields;
  save: (fields: PartnerFields) => Promise<void>;
  cancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const issue = partnerError(values);
    setError(issue);
    if (issue || busy) return;
    setBusy(true);
    try {
      await save(values);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={s.form} onSubmit={submit}>
      <h3 ref={heading} tabIndex={-1}>
        {initial.name ? "更正合作资源" : "录入合作资源"}
      </h3>
      <div className={s.formGrid}>
        <label>
          资源类型
          <select
            value={values.type}
            onChange={(e) => setValues({ ...values, type: e.target.value as PartnerType })}
          >
            {partnerTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        {entryFields.map(({ key, label, input, wide, required }) => (
          <label key={key} className={wide ? s.wide : undefined}>
            {label}
            {required && " *"}
            {wide ? (
              <textarea
                maxLength={1500}
                rows={2}
                value={values[key]}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            ) : (
              <input
                required={required}
                type={input ?? "text"}
                maxLength={input === "url" ? 2048 : 1500}
                value={values[key]}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            )}
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <div className={s.actions}>
        <button type="submit" className={s.primary} disabled={busy}>
          {busy ? "正在保存…" : "保存档案"}
        </button>
        <button type="button" onClick={cancel} disabled={busy}>
          取消
        </button>
      </div>
    </form>
  );
}

export default function PartnersPanel({
  resources,
  canEdit = false,
}: {
  resources: PartnerResource[];
  canEdit?: boolean;
}) {
  const { rows, save } = useSharedEntries("partners");
  const [type, setType] = useState<PartnerType | "">("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ id: string; initial: PartnerFields } | null>(null);
  const [message, setMessage] = useState("");
  const heading = useId();
  const catalog = useMemo(() => mergePartners(resources, rows), [resources, rows]);
  const shown = useMemo(() => filterPartners(catalog, type, query), [catalog, type, query]);

  function start(resource?: PartnerResource) {
    setMessage("");
    setEditing({
      id: resource?.id ?? crypto.randomUUID(),
      initial: resource?.fields ?? blankPartner(),
    });
  }
  async function commit(fields: PartnerFields) {
    if (!editing) return;
    await save(editing.id, fields);
    setEditing(null);
    setType("");
    setQuery(fields.name);
    setMessage("已保存合作资源。");
  }
  return (
    <section className={s.panel} aria-labelledby={heading}>
      <div className={s.top}>
        <div>
          <h2 id={heading}>合作资源</h2>
          <p>查找版权方、授权代理、活动场地与主办机构的公开对接入口。</p>
        </div>
        {canEdit && !editing && (
          <button className={s.primary} onClick={() => start()}>
            录入资源
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {canEdit && editing && (
        <PartnerForm
          key={editing.id}
          initial={editing.initial}
          save={commit}
          cancel={() => setEditing(null)}
        />
      )}
      <div className={s.tools}>
        <label>
          查找资源
          <input
            type="search"
            value={query}
            placeholder="资源、机构、角色或饮品品牌"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          资源类型
          <select value={type} onChange={(e) => setType(e.target.value as PartnerType | "")}>
            <option value="">全部类型</option>
            {partnerTypes.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <span role="status">{shown.length} 项资源</span>
      </div>
      {!shown.length && (
        <div className={s.empty}>
          {catalog.length ? (
            <>
              没有符合条件的资源。{" "}
              <button
                onClick={() => {
                  setType("");
                  setQuery("");
                }}
              >
                清除筛选
              </button>
            </>
          ) : (
            "当前范围暂无合作资源。"
          )}
        </div>
      )}
      <div className={s.list}>
        {shown.map((r) => {
          const f = r.fields;
          return (
            <article className={s.card} key={r.id}>
              <div className={s.title}>
                <span>{f.type}</span>
                <h3>{f.name}</h3>
                {f.type === "IP" && (
                  <a href={"/uplift?view=slots&ip=" + encodeURIComponent(f.name)}>
                    IP 事件时间线 →
                  </a>
                )}
              </div>
              {f.organization && <p className={s.byline}>{f.organization}</p>}
              {f.scope && <p>{f.scope}</p>}
              {f.contactUrl && (
                <div className={s.contact}>
                  <LinkOut href={f.contactUrl}>{f.contactLabel || "机构公开商务入口"}</LinkOut>
                </div>
              )}
              <details className={s.details}>
                <summary>合作记录与待询事项</summary>
                <h4>已核实的饮品合作与活动</h4>
                {f.latestCooperation && (
                  <p>
                    {f.latestCooperation} <LinkOut href={f.cooperationSource}>来源</LinkOut>
                  </p>
                )}
                {r.examples.map((e) => (
                  <p key={e.caseId}>
                    <strong>{e.brand}</strong> <time dateTime={e.date}>{e.date}</time>
                    <br />
                    {e.action} <LinkOut href={e.url}>活动原文</LinkOut>
                  </p>
                ))}
                {!f.latestCooperation && !r.examples.length && (
                  <p className={s.byline}>尚未收录可引用的饮品合作记录。</p>
                )}
                <h4>商务待确认</h4>
                <dl>
                  <dt>权益与排他</dt>
                  <dd>{f.rightsToConfirm || "待向机构查询"}</dd>
                  <dt>档期</dt>
                  <dd>{f.scheduleToConfirm || "待向机构查询"}</dd>
                </dl>
                <footer>
                  <LinkOut href={f.sourceUrl}>{f.sourceTitle || "档案来源"}</LinkOut>
                  {f.verifiedOn && <small>来源核对 {f.verifiedOn}</small>}
                  {canEdit && !editing && <button onClick={() => start(r)}>更正档案</button>}
                </footer>
              </details>
            </article>
          );
        })}
      </div>
    </section>
  );
}

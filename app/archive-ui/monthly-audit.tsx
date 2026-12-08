"use client";
import { useRef, useState } from "react";
import { brandShort, campaignEvents, eventInMonth } from "../../lib/archive/campaign-view";
import type { Brand, CaseSummary } from "../../lib/archive/domain";
import snapshot from "../../lib/archive/monthly-audit.json";
import {
  monthCoverage,
  coverageMessage,
  type AuditLead,
} from "../../lib/archive/monthly-audit-view";
import s from "./monthly-audit.module.css";
const audit: {
  caseIds: string[];
  brandIds: string[];
  months: string[];
  pending: AuditLead[];
  reviewedAt: string;
  cutoff: string;
  method: string;
} = snapshot;

export function MonthlyAudit({
  cases,
  brands,
  brand,
  month,
  count,
  filtered,
  onSelect,
  onPick,
}: {
  cases: CaseSummary[];
  brands: Brand[];
  brand: string;
  month: string;
  count: number;
  filtered: boolean;
  onSelect: (brand: string, month: string) => void;
  onPick: (id: string) => void;
}) {
  const [ledgerOpen, setLedgerOpen] = useState(false),
    root = useRef<HTMLElement>(null);
  const available = audit.caseIds.some((id) => cases.some((c) => c.id === id));
  const audited =
    available && audit.months.includes(month) && (!brand || audit.brandIds.includes(brand));
  const data = monthCoverage(
    cases,
    month,
    brand,
    available ? audit.pending.filter((l) => brands.some((b) => b.id === l.brandId)) : [],
  );
  const notice = coverageMessage({
    month,
    count,
    filtered,
    audited,
    pending: data.leads.length + data.uncertain.length,
  });
  return (
    <section ref={root} className={s.root} aria-label="月度收录与核查">
      <div className={s.notice} data-empty={!count || undefined}>
        <div>
          <strong>{notice.title}</strong>
          <p>{notice.text}</p>
        </div>
        {audited && (
          <span>
            核查于 {audit.reviewedAt}
            <br />
            历史核查截止 {audit.cutoff}
          </span>
        )}
      </div>
      {audited && (
        <div className={s.stats}>
          <span>
            <b>{data.recorded.length}</b> 场有来源记载
          </span>
          <span>
            <b>{data.planned.length}</b> 场仅有预告
          </span>
          <span>
            <b>{data.leads.length + data.uncertain.length}</b> 条待核
          </span>
          {filtered && (
            <small>以上覆盖统计按品牌与月份计算，不受关键词、类型及报道开关影响。</small>
          )}
        </div>
      )}
      {available && (
        <details
          className={s.ledger}
          open={ledgerOpen}
          onToggle={(e) => setLedgerOpen(e.currentTarget.open)}
        >
          <summary>
            查看各品牌逐月收录{" "}
            <span>
              {brands.filter((b) => audit.brandIds.includes(b.id)).length} 个品牌 ·{" "}
              {audit.months.length
                ? `${Number(audit.months[0].slice(5))}—${Number(audit.months[audit.months.length - 1].slice(5))} 月`
                : "逐月"}
            </span>
          </summary>
          <p>
            {audit.method} 历史底表核查截至 {audit.cutoff}
            ；后续采集按各活动来源另行收录。表格不受当前筛选影响。数字表示有来源记载的活动数，“预”表示仅有预告，“待”表示待核。
          </p>
          <div className={s.tableScroll} tabIndex={0} aria-label="品牌逐月核查表，可横向滚动">
            <table>
              <thead>
                <tr>
                  <th scope="col">品牌</th>
                  {audit.months.map((m) => (
                    <th scope="col" key={m}>
                      {Number(m.slice(5))}月
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {brands
                  .filter((b) => audit.brandIds.includes(b.id))
                  .map((b) => (
                    <tr key={b.id}>
                      <th scope="row">{brandShort(b.name)}</th>
                      {audit.months.map((m) => {
                        const d = monthCoverage(cases, m, b.id, audit.pending),
                          pending = d.leads.length + d.uncertain.length;
                        return (
                          <td key={m}>
                            <button
                              data-selected={(brand === b.id && month === m) || undefined}
                              onClick={() => {
                                setLedgerOpen(false);
                                onSelect(b.id, m);
                                root.current?.scrollIntoView({ block: "center" });
                              }}
                              aria-label={`${b.name} ${m}，${d.recorded.length} 场来源记载，${d.planned.length} 场仅预告，${pending} 条待核`}
                            >
                              <b>{d.recorded.length || "—"}</b>
                              {d.planned.length > 0 && <small>预 {d.planned.length}</small>}
                              {pending > 0 && <em>待 {pending}</em>}
                              {!d.recorded.length && !d.planned.length && !pending && (
                                <small>待补</small>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {audited && data.leads.length + data.uncertain.length > 0 && (
        <details className={s.leads} key={`${brand}-${month}`} open={!count}>
          <summary>
            本月待核 <b>{data.leads.length + data.uncertain.length}</b>
            <span>新线索与案卷待核阶段</span>
          </summary>
          <ul>
            {data.leads.map((l, i) => (
              <li key={i}>
                <div>
                  <b>
                    {l.brand} · {l.title}
                  </b>
                  <span>待核</span>
                </div>
                <p>{l.reason}</p>
                <a href={l.source.url} target="_blank" rel="noopener noreferrer">
                  查看线索来源 ↗
                </a>
              </li>
            ))}
            {data.uncertain.map((c) => (
              <li key={c.id}>
                <div>
                  <b>{c.title}</b>
                  <span>案卷待核</span>
                </div>
                <p>
                  {campaignEvents(c)
                    .filter((e) => e.status === "unverified" && eventInMonth(e, month))
                    .map((e) => e.label + "：" + e.note)
                    .join("；")}
                </p>
                <button className={s.caseLink} onClick={() => onPick(c.id)}>
                  查看待核阶段与证据 ↗
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

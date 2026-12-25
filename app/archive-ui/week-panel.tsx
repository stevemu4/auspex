"use client";
import { conflicts } from "../../lib/archive/corrections";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarRange, ClipboardCheck, FolderPlus, TimerReset } from "lucide-react";
import type { Week } from "../../lib/archive/week";
import type { CaseRecord, CaseSummary } from "../../lib/archive/domain";
import { api, connectionMessage } from "./archive-api";
import s from "./cycle.module.css";
const tabs = [
  ["added", "本周收录", FolderPlus],
  ["started", "活动开始", CalendarRange],
  ["review", "到期回验", ClipboardCheck],
  ["unknown", "待补日期", TimerReset],
] as const;
export function WeekPanel({ children }: { children?: ReactNode }) {
  const [data, set] = useState<Week>(),
    [err, error] = useState(""),
    [retry, refresh] = useState(0),
    [tab, pick] = useState<(typeof tabs)[number][0]>("added"),
    [limit, more] = useState(3);
  useEffect(() => {
    let active = true;
    const load = () =>
      api<Week>("/api/archive/week")
        .then((x) => {
          if (active) {
            set(x);
            error("");
          }
        })
        .catch((e) => {
          if (active) {
            error(connectionMessage(e));
            set(undefined);
          }
        });
    void load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, [retry]);
  const rows = data?.[tab];
  return (
    <section className={s.week} aria-label="本周研究">
      <div className={s.top}>
        <h2>本周</h2>
        <span>
          {data
            ? data.start.slice(5).replace("-", " / ") +
              " — " +
              data.today.slice(5).replace("-", " / ")
            : "按北京时间"}
        </span>
        <Link href="/calendar">竞品日历 ↗</Link>
      </div>
      <div className={s.tabs}>
        {tabs.map(([k, label, Icon]) => (
          <button
            type="button"
            key={k}
            aria-pressed={tab === k}
            onClick={() => {
              pick(k);
              more(3);
            }}
          >
            <Icon size={17} />
            {label}
            <b>{data?.[k].count ?? "–"}</b>
          </button>
        ))}
      </div>
      {err ? (
        <p role="alert">
          {err} <button onClick={() => refresh(retry + 1)}>重试</button>
        </p>
      ) : !rows ? (
        <p>正在读取本周案卷…</p>
      ) : (
        <>
          {rows.items.slice(0, limit).map((r) => (
            <Link
              className={s.row}
              key={r.id}
              href={"/c/" + encodeURIComponent(r.id) + (tab === "review" ? "#review" : "")}
              prefetch={false}
            >
              <time>{r.date?.slice(5) || "待核"}</time>
              <b>{r.brand}</b>
              <span>{r.title}</span>
              <ArrowUpRight size={15} />
            </Link>
          ))}
          {!rows.count && (
            <p>
              {tab === "review"
                ? "没有到期未完成的回验。"
                : tab === "unknown"
                  ? "暂无待补回验日期的判断。"
                  : tab === "started"
                    ? "本周尚无记录了开始日的活动。"
                    : "本周还没有收录新案卷。"}
            </p>
          )}
          <div className={s.footer}>
            {rows.count > limit && (
              <button onClick={() => more(limit + 12)}>
                继续查看 · 还有 {rows.count - limit} 份
              </button>
            )}
            {limit > 3 && <button onClick={() => more(3)}>收起列表</button>}
            {children}
          </div>
        </>
      )}
    </section>
  );
}
export function Review({
  c,
  edit,
  busy,
  save,
}: {
  c: CaseRecord;
  edit: boolean;
  busy: boolean;
  save: (action: string, body: Record<string, unknown>) => Promise<void>;
}) {
  const rows = c.runs.at(-1)?.inferences || [];
  const counted = rows.filter((i) => i.verdict && !i.needsReview);
  const n = (v: string) => counted.filter((i) => i.verdict === v).length;
  return (
    <section className={s.review} id="review">
      <div className={s.top}>
        <h2>判断回验</h2>
        <span>
          {!rows.length
            ? "暂无反推"
            : c.signal?.reviewedAt
              ? "已完成"
              : c.signal?.reviewDueAt
                ? "建议回验日 " + c.signal.reviewDueAt
                : "回验日待补"}
        </span>
        <Link href={"/c/" + c.id + "/research"}>研究材料 ↗</Link>
      </div>
      {c.facts.some((f) => f.confirmedBy && conflicts(c.facts, f)) && (
        <p role="alert">同一字段存在多个已确认值，请在研究材料中选择采用哪一条。</p>
      )}
      {rows.length > 0 && (
        <p>
          证实 {n("证实")}　证伪 {n("证伪")}　无从得知 {n("无从得知")}　待核{" "}
          {rows.length - counted.length}
        </p>
      )}
      {rows.map((i) => (
        <details key={i.id} className={s.judge}>
          <summary>
            {i.question} · {i.needsReview ? "需复核" : i.verdict || "待回验"}
          </summary>
          <p>{i.answer}</p>
          <p>
            依据 ·{" "}
            {c.facts
              .filter((f) => i.factIds.includes(f.id) && f.confirmedBy)
              .map((f) => f.value)
              .join(" / ") || "暂无已确认事实"}
          </p>
          {i.verdict && (
            <p>
              {i.needsReview ? "历史结论" : "团队结论"} · {i.verdict}　{i.verdictNote}
            </p>
          )}
          {edit && (
            <form
              className={s.tools}
              onSubmit={(e) => {
                e.preventDefault();
                void save("verdict", {
                  inferenceId: i.id,
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              <input
                aria-label="回验依据"
                required
                name="note"
                maxLength={2000}
                defaultValue={i.verdictNote}
                placeholder="记录依据或暂时无法判断的原因"
              />
              <select aria-label="回验结论" name="verdict" defaultValue={i.verdict || ""} required>
                <option value="">选择结论</option>
                {["证实", "证伪", "无从得知"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <button disabled={busy}>保存回验</button>
            </form>
          )}
        </details>
      ))}
    </section>
  );
}
export function meetingBrief(rows: CaseSummary[]) {
  const lines = [
    "# 本周案例参考",
    "",
    "内部讨论 · 日期和门槛以原始资料为准，不能据此推断经营效果。",
  ];
  for (const [i, c] of rows.entries()) {
    lines.push(
      "",
      "## " + (i + 1) + "　" + c.brandName + " · " + c.title,
      [c.start || "日期待核", c.end || "结束日待核", c.dateBasis].join(" / "),
      "",
      "- 机制　" + (c.mechanic || "待补"),
      "- 门槛　" + (c.threshold || "待核"),
      "- 周边　" + (c.merch?.join("、") || "待补"),
      "- 回验　" + (c.signal?.reviewedAt ? "已回验" : c.signal?.reviewDueAt || "待定"),
      "- [查阅案卷与来源](" +
        location.origin +
        "/c/" +
        encodeURIComponent(c.id) +
        ") · v" +
        c.version,
    );
  }
  lines.push("", "## 讨论记录", "- 哪个变量值得小范围试验？", "- 如何对照？谁负责、何时回验？");
  const url = URL.createObjectURL(
    new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "AUSPEX-周会参考包.md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import Link from "next/link";
import type { ReactNode } from "react";
import s from "./uplift.module.css";
export const money = (fen: number | null | undefined, precision = 0) =>
  fen == null
    ? "—"
    : (fen / 100).toLocaleString("zh-CN", {
        maximumFractionDigits: precision,
        minimumFractionDigits: precision,
      });
export const pct = (r: number | null | undefined) => (r == null ? "—" : (r * 100).toFixed(1) + "%");
export function Empty({
  children,
  link,
  label,
}: {
  children: ReactNode;
  link?: string;
  label?: string;
}) {
  return (
    <div className={s.empty}>
      {children}
      {link && <Link href={link}>{label || "去登记"} →</Link>}
    </div>
  );
}
export function Stat({
  name,
  value,
  detail,
}: {
  name: string;
  value: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className={s.stat}>
      <small>{name}</small>
      <strong>{value}</strong>
      {detail && <span>{detail}</span>}
    </div>
  );
}
export function Table({
  cols,
  rows,
  empty = "暂无记录",
}: {
  cols: string[];
  rows: ReactNode[][];
  empty?: string;
}) {
  return rows.length ? (
    <div className={s.scroll}>
      <table>
        <thead>
          <tr>
            {cols.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>{empty}</Empty>
  );
}
export const opts = (v: string[]) => v.map((value) => ({ value, label: value }));
export const url = (view: string, query: Record<string, string | undefined> = {}) =>
  "/uplift?" +
  new URLSearchParams(
    Object.entries({ view, ...query }).filter((pair): pair is [string, string] => !!pair[1]),
  ).toString();
export function DateLabel({ day }: { day: string }) {
  return (
    <span>
      {day.slice(5).replace("-", " / ")} · 周
      {"日一二三四五六"[new Date(day + "T00:00:00Z").getUTCDay()]}
    </span>
  );
}

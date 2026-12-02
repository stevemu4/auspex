"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { CaseSummary } from "../../lib/archive/domain";
import s from "./archive.module.css";

export function ArchiveSearch({
  query,
  setQuery,
  filtered,
  filters,
}: {
  query: string;
  setQuery: (value: string) => void;
  filtered: CaseSummary[];
  filters: ReactNode;
}) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = filtered.filter((c) =>
    words.every((w) =>
      JSON.stringify([
        c.brandName,
        c.title,
        c.mechanic,
        c.threshold,
        c.merch,
        c.platforms,
        c.ip,
        c.start,
      ])
        .toLowerCase()
        .includes(w),
    ),
  );
  const quickSuggestions = [
    ...new Set([
      ...filtered.slice(0, 6).map((c) => c.brandName),
      ...filtered
        .slice(0, 4)
        .map((c) => c.start.slice(0, 7))
        .filter((m) => /^\d{4}-\d{2}$/.test(m)),
    ]),
  ].slice(0, 6);

  return (
    <>
      <div className={s.eyebrow}>ASK THE ARCHIVE</div>
      <h1>问询</h1>
      <p className={s.muted}>输入品牌、IP、机制或月份（空格分隔多条件），即时检索已收录案卷。</p>
      <div className={s.filters}>
        <input
          aria-label="搜索案卷"
          placeholder="如：桂花 / 游戏 / 2026-09"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button type="button" className={s.textbtn} onClick={() => setQuery("")}>
            清空
          </button>
        )}
      </div>
      {!query && quickSuggestions.length > 0 && (
        <div className={s.filters} aria-label="快捷检索词">
          {quickSuggestions.map((tag) => (
            <button key={tag} type="button" className={s.textbtn} onClick={() => setQuery(tag)}>
              {tag}
            </button>
          ))}
        </div>
      )}
      {filters}
      <p className={`${s.muted} ${s.tabular}`}>
        {hits.length ? `找到 ${hits.length} 份案卷；点击查看原始依据。` : "没有符合条件的案卷。"}
        {!hits.length && query && (
          <>
            {" "}
            <button type="button" className={s.textbtn} onClick={() => setQuery("")}>
              清除关键词
            </button>
          </>
        )}
      </p>
      <ul className={s.hits}>
        {hits.map((c) => (
          <li key={c.id}>
            <Link href={"/c/" + c.id}>
              <time className={s.num}>{c.start}</time>
              <span>{c.brandName}</span>
              <span>
                {c.title}
                <small className={s.muted}>　{c.mechanic}</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

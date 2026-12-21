"use client";
import { inCalendarMonth } from "../../lib/archive/calendar-view";
import { archiveSearchUrl } from "../../lib/archive/search-state";
import { brandColor } from "../../lib/archive/brand-colors";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import type { CaseSummary } from "../../lib/archive/domain";
import s from "./archive.module.css";

export function ArchiveSearch({
  query,
  setQuery,
  allCases,
  filtered,
  filters,
  type,
  selected,
  select,
  saving,
}: {
  query: string;
  setQuery: (value: string) => void;
  filtered: CaseSummary[];
  allCases: CaseSummary[];
  filters: ReactNode;
  type: string;
  selected: string[];
  select: (id: string) => void;
  saving: boolean;
}) {
  useEffect(() => {
    const next = archiveSearchUrl(query, type);
    if (
      window.location.pathname === "/ask" &&
      next !== window.location.pathname + window.location.search
    )
      window.history.replaceState(null, "", next);
  }, [query, type]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = filtered.filter((c) => {
    const haystack = [
      c.brandName,
      c.title,
      c.mechanic,
      c.threshold,
      ...(c.merch || []),
      ...(c.platforms || []),
      c.ip?.name || "",
      c.ip?.kind || "",
      c.start,
    ]
      .join(" ")
      .toLowerCase();
    return words.every((w) =>
      /^\d{4}-(0[1-9]|1[0-2])$/.test(w) ? inCalendarMonth(c, w) : haystack.includes(w),
    );
  });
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
      <div className={s.eyebrow}>SEARCH ARCHIVE</div>
      <h1>案卷检索</h1>
      <p className={s.muted}>输入品牌、IP、机制或月份（空格分隔多条件），即时检索已收录案卷。</p>
      <div className={s.searchTools}>
        <div className={s.filters}>
          <input
            id="archive-search"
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
        {filters}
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
      <div className={s.selectionLine} role="status">
        <span>
          已选 {selected.length} / 3{" "}
          {saving ? " · 正在保存…" : selected.length === 3 ? " · 已选满" : ""}
        </span>
        <div className={s.tray}>
          {selected.map((id) => {
            const row = allCases.find((c) => c.id === id);
            return row ? (
              <button
                key={id}
                title={row.brandName + " · " + row.title}
                aria-label={"移出对比 " + row.brandName + " " + row.title}
                onClick={() => select(id)}
              >
                <span>
                  {row.brandName} · {row.title}
                </span>{" "}
                ×
              </button>
            ) : null;
          })}
        </div>
        {selected.length > 0 && !saving && (
          <Link prefetch={false} href="/compare">
            查看对比 →
          </Link>
        )}
      </div>
      <ul className={s.hits}>
        {hits.map((c) => (
          <li key={c.id}>
            <Link href={archiveSearchUrl(query, type, c.id)}>
              <time className={s.num}>{c.start || "日期待核"}</time>
              <span>
                <i className={s.brandDot} style={{ background: brandColor(c.brandName) }} />
                {c.brandName}
              </span>
              <span>
                {c.title}
                {c.mechanic && <small className={s.muted}>　{c.mechanic}</small>}
              </span>
            </Link>
            <button
              type="button"
              className={s.pickHit}
              aria-pressed={selected.includes(c.id)}
              disabled={!selected.includes(c.id) && selected.length >= 3}
              onClick={() => select(c.id)}
            >
              {selected.includes(c.id) ? "已加入 ✓" : "加入对比"}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

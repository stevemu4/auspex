import { RetryBoard } from "../retry-board";
import Link from "next/link";
import { AccountAuth } from "../../../../archive-ui/account-auth";
import { notFound } from "next/navigation";
import { archivePageContext } from "../../../../archive-ui/server";
import { ownsPrivateRooms } from "../../../../../lib/archive/private-rooms";
import { readXhsHistory } from "../../../../../lib/archive/xhs-history";
import { dayKey } from "../../../../../lib/collection/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { title: "历史笔记与图片 · AUSPEX" };
const path = "/admin/collection/brands/history";

const styles = `
.note-history {min-height:100vh;background:var(--ui-bg-solid,#f5f3ee);color:var(--ui-ink,#17191c);font:14px/1.65 var(--ui-font);padding:clamp(18px,4vw,44px)}
.note-history .inner {max-width:980px;margin:auto}
.note-history a {color:var(--ui-accent,#145348);text-underline-offset:3px}
.note-history h1 {font-size:clamp(24px,4vw,34px);margin:14px 0 4px;font-weight:700}
.note-history h2 {font-size:17px;font-weight:600;margin:4px 0 6px;overflow-wrap:anywhere}
.note-history .quiet,.note-history figcaption {color:var(--ui-muted,#5c626b);font-size:13px}
.note-history p {margin:4px 0 12px}
.note-history form,.note-history .pager {display:flex;align-items:end;gap:14px;flex-wrap:wrap}
.note-history form {margin:20px 0;padding:14px;background:#fff;border:1px solid var(--ui-line,#dfdcd4);border-radius:8px}
.note-history label {display:grid;gap:4px;font-size:12px;color:var(--ui-muted,#5c626b)}
.note-history :is(select,button) {color:var(--ui-ink,#17191c);background:#fff;border:1px solid var(--ui-line,#dfdcd4);border-radius:6px;padding:7px 12px;font:inherit}
.note-history button {background:var(--ui-accent,#145348);color:#fff;border-color:var(--ui-accent,#145348);cursor:pointer;font-weight:600}
.note-history article {background:#fff;border:1px solid var(--ui-line,#dfdcd4);border-radius:8px;padding:18px;margin-bottom:12px;overflow-wrap:anywhere}
.note-history details {margin:8px 0 12px}
.note-history summary {cursor:pointer;color:var(--ui-accent,#145348);font-weight:500}
.note-history .body {white-space:pre-wrap}
.note-history .gallery {display:flex;flex-wrap:wrap;gap:12px}
.note-history figure {width:min(146px,43%);margin:8px 0}
.note-history img {display:block;width:100%;height:124px;object-fit:contain;background:#f5f3ee;border:1px solid var(--ui-line,#dfdcd4);border-radius:5px}
.note-history figcaption {padding-top:4px}
.note-history .pager {justify-content:center;align-items:center;margin:20px auto}
`;

type Query = Record<string, string | string[] | undefined>;
const first = (value: Query[string]) => (Array.isArray(value) ? value[0] : value);

function pageUrl(page: number, year: string, brand: string) {
  const search = new URLSearchParams({ page: String(page) });
  if (year) search.set("year", year);
  if (brand) search.set("brand", brand);
  return path + "?" + search.toString();
}

export default async function Page({ searchParams }: { searchParams: Promise<Query> }) {
  const ctx = await archivePageContext();
  if (!ctx) return <AccountAuth />;
  if (!ctx.admin || !ownsPrivateRooms(ctx.user)) notFound();
  const query = await searchParams;
  const today = dayKey();
  let history;
  try {
    history = readXhsHistory(today, {
      year: first(query.year),
      brand: first(query.brand),
      page: first(query.page),
    });
  } catch {
    return (
      <main className="note-history">
        <style>{styles}</style>
        <div className="inner">
          <Link href="/admin/collection/brands">返回品牌官号看板</Link>
          <h1>历史笔记与图片</h1>
          <p>暂时无法读取官号巡检库，请稍后刷新。</p>
          <RetryBoard />
        </div>
      </main>
    );
  }
  const { notes, brands, year, brand, page, pages, total } = history;
  const lastYear = Number(today.slice(0, 4));
  const years = Array.from({ length: lastYear - 2024 + 1 }, (_, index) => String(lastYear - index));
  return (
    <main className="note-history">
      <style>{styles}</style>
      <div className="inner">
        <Link href="/admin/collection/brands">返回品牌官号看板</Link>
        <h1>历史笔记与图片</h1>
        <p className="quiet">
          2024-01-01 至 {today} · 上海时间。缺少发布日期的笔记按首次发现日收录。
        </p>
        <form action={path} method="get">
          <label>
            年份
            <select name="year" defaultValue={year}>
              <option value="">全部年份</option>
              {years.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            品牌
            <select name="brand" defaultValue={brand}>
              <option value="">全部品牌</option>
              {brands.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">筛选</button>
        </form>
        <p>共 {total.toLocaleString("zh-CN")} 篇笔记</p>
        {!history.mediaAvailable && <p role="status">归档图片清单暂不可用。</p>}
        {notes.length === 0 && <p>所选范围内暂无笔记。</p>}
        {notes.map((note) => (
          <article key={note.id}>
            <div className="quiet">
              {note.brand} · {note.published ? "发布" : "首次发现"}{" "}
              <time dateTime={note.day}>{note.day}</time>
            </div>
            <h2>{note.title || "未收录标题"}</h2>
            {note.body.trim() ? (
              <details>
                <summary>查看笔记正文</summary>
                <p className="body">{note.body}</p>
              </details>
            ) : (
              <p className="quiet">仅有索引，暂无正文</p>
            )}
            {note.url && (
              <a href={note.url} target="_blank" rel="noopener noreferrer">
                查看原帖 ↗
              </a>
            )}
            <p className="quiet">
              {history.mediaAvailable && <>已恢复 {note.photos.length} 个图位 · </>}
              {note.totalPhotos === null || (!note.body.trim() && note.totalPhotos === 0)
                ? "原帖图位数未知"
                : `原帖共 ${note.totalPhotos} 个图位`}
            </p>
            {note.photos.length > 0 && (
              <div className="gallery">
                {note.photos.map((photo) => {
                  const src = "/api/admin/xhs-history-media/" + photo.key;
                  return (
                    <figure key={photo.position}>
                      <a href={src} target="_blank" rel="noopener noreferrer">
                        {/* Use the authenticated route directly so each image request checks the session. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={src}
                          width={photo.width}
                          height={photo.height}
                          loading="lazy"
                          decoding="async"
                          alt={`${note.brand}笔记第 ${photo.position} 图，${photo.kind}`}
                        />
                      </a>
                      <figcaption>
                        图 {photo.position} · {photo.kind}
                        <br />
                        {photo.width} × {photo.height}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            )}
          </article>
        ))}
        {total > 0 && (
          <nav className="pager" aria-label="历史笔记分页">
            {page > 1 && (
              <Link prefetch={false} href={pageUrl(page - 1, year, brand)}>
                上一页
              </Link>
            )}
            <span>
              第 {page} / {pages} 页
            </span>
            {page < pages && (
              <Link prefetch={false} href={pageUrl(page + 1, year, brand)}>
                下一页
              </Link>
            )}
          </nav>
        )}
      </div>
    </main>
  );
}

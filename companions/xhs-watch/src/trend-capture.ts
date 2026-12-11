import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright";
import type { DatabaseSync } from "node:sqlite";
import type { Config } from "./config.ts";
import { categories, sentiments, cleanComment, termCounts } from "./trend-store.ts";

export async function saveAvatar(
  page: Page,
  db: DatabaseSync,
  brand: string,
  dir: string,
  at: string,
) {
  if (
    db
      .prepare("SELECT 1 FROM brand_avatars WHERE brand=? AND julianday(?)-julianday(at)<7")
      .get(brand, at)
  )
    return;
  const image = page
    .locator(
      ".user-info img.avatar, .user-info .avatar img, .user-page-header img.avatar, .user-image img",
    )
    .first();
  if (
    !(await image.isVisible()) ||
    !(await image.evaluate(
      (el) => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0,
    ))
  )
    return;
  const bytes = await image.screenshot({ type: "png", timeout: 2000 });
  if (bytes.length > 700000) return;
  const hash = createHash("sha256").update(bytes).digest("hex");
  await mkdir(join(dir, "avatars"), { recursive: true });
  await writeFile(join(dir, "avatars", hash + ".png"), bytes, { mode: 0o600 });
  db.prepare("INSERT OR REPLACE INTO brand_avatars VALUES(?,?,?)").run(brand, hash, at);
}
export async function visibleComments(page: Page) {
  const selector = [
    ".comments-container .comment-item .content",
    ".comments-container .comment-inner-container .content",
    ".comments-container .comment-item .note-text",
    ".parent-comment .comment-item > .right .content",
  ].join(", ");
  const elements = page.locator(selector);
  // Comments hydrate after the note. Wait on this page without scrolling or reopening it.
  await elements
    .first()
    .waitFor({ state: "visible", timeout: 2200 })
    .catch(() => {});
  const texts = await elements.evaluateAll((nodes) =>
    nodes
      .filter((el) => {
        if (
          !(el instanceof HTMLElement) ||
          !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          return false;
        if (nodes.some((other) => other !== el && other.contains(el))) return false;
        const r = el.getBoundingClientRect();
        const left = Math.max(0, r.left),
          right = Math.min(innerWidth, r.right);
        const top = Math.max(0, r.top),
          bottom = Math.min(innerHeight, r.bottom);
        if (left >= right || top >= bottom) return false;
        const visible = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return visible !== null && el.contains(visible);
      })
      .slice(0, 20)
      .map((el) => (el as HTMLElement).innerText),
  );
  return texts.map(cleanComment).filter(Boolean);
}

export async function classifyVisible(
  page: Page,
  db: DatabaseSync,
  cfg: Config,
  id: string,
  account: string,
) {
  if (db.prepare("SELECT 1 FROM comment_batches WHERE note_id=? AND state='done'").get(id)) return;
  const at = new Date().toISOString();
  const texts = await visibleComments(page);
  if (!texts.length) {
    // Preserve an existing pending classification for its next scheduled attempt.
    db.prepare("INSERT OR IGNORE INTO comment_batches VALUES(?,'no_visible',?)").run(id, at);
    return;
  }
  db.prepare("INSERT OR REPLACE INTO comment_batches VALUES(?,'pending',?)").run(id, at);
  const r = await fetch(cfg.ingestUrl + "/comment-categories", {
    method: "POST",
    headers: { authorization: "Bearer " + cfg.ingestToken, "content-type": "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(24000),
    body: JSON.stringify({ account, texts }),
  });
  if (!r.ok) return;
  const rows = (await r.json()).labels;
  if (
    !Array.isArray(rows) ||
    rows.length !== texts.length ||
    rows.some((x) => !categories.includes(x?.category) || !sentiments.includes(x?.sentiment))
  )
    return;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM comment_terms WHERE note_id=?").run(id);
    const putTerm = db.prepare("INSERT INTO comment_terms VALUES(?,?,?)");
    for (const t of termCounts(texts)) putTerm.run(id, t.term, t.count);
    db.prepare("DELETE FROM note_comments WHERE note_id=?").run(id);
    const ins = db.prepare(
      "INSERT INTO note_comments VALUES(?,?,?,?,1) ON CONFLICT(note_id,category,sentiment) DO UPDATE SET count=count+1",
    );
    for (const row of rows) ins.run(id, at, row.category, row.sentiment);
    db.prepare("UPDATE comment_batches SET state='done',at=? WHERE note_id=?").run(at, id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

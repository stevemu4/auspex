import type { DatabaseSync } from "node:sqlite";

export const focusAccounts = ["linlee", "ningji", "heytea", "chagee"];
export const categories = ["问门店", "问价格", "夸口味", "晒周边", "求返场", "吐槽排队", "其他"];
export const sentiments = ["正", "中", "负"];
export function initTrends(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS note_like_samples(note_id TEXT NOT NULL, profile_id TEXT NOT NULL, brand TEXT NOT NULL, at TEXT NOT NULL, likes_raw TEXT NOT NULL, PRIMARY KEY(note_id,at));
  CREATE INDEX IF NOT EXISTS like_samples_at ON note_like_samples(at);
  CREATE TABLE IF NOT EXISTS brand_avatars(brand TEXT PRIMARY KEY, hash TEXT NOT NULL, at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS note_snapshots(note_id TEXT NOT NULL,hour INTEGER NOT NULL,at TEXT NOT NULL,likes INTEGER,collects INTEGER,comments INTEGER,PRIMARY KEY(note_id,hour));
  CREATE TABLE IF NOT EXISTS comment_terms(note_id TEXT NOT NULL,term TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(note_id,term));
  CREATE TABLE IF NOT EXISTS comment_batches(note_id TEXT PRIMARY KEY,state TEXT NOT NULL,at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS note_comments(note_id TEXT NOT NULL,at TEXT NOT NULL,category TEXT NOT NULL,sentiment TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(note_id,category,sentiment));`);
}
export function recordLikes(
  db: DatabaseSync,
  profile: string,
  brand: string,
  cards: { noteId: string; likes: string | null }[],
  at: string,
) {
  const put = db.prepare("INSERT OR IGNORE INTO note_like_samples VALUES(?,?,?,?,?)");
  for (const c of cards)
    if (/^[a-f0-9]{24}$/.test(c.noteId) && c.likes && /^\d[\d,.]*(?:万|亿|w)?$/i.test(c.likes))
      put.run(c.noteId, profile, brand, at, c.likes);
}
export function revisits(db: DatabaseSync, now: string, limit: number) {
  return db
    .prepare(
      `WITH candidates AS (SELECT note_id,brand,account,url,published_at, (julianday(?) - julianday(published_at))*24 AS age FROM notes
    WHERE account IN ('linlee','ningji','heytea','chagee') AND body<>'' AND push_status NOT LIKE 'skipped_%' AND precision IN ('minute','exact')
    AND published_at >= strftime('%Y-%m-%dT%H:%M:%fZ',?,'-4 days')),
    due AS (SELECT *, CASE WHEN age>=72 THEN 72 ELSE 24 END AS hour FROM candidates WHERE (age>=24 AND age<48) OR (age>=72 AND age<96))
    SELECT note_id,account,url,hour FROM due WHERE NOT EXISTS(SELECT 1 FROM note_snapshots s WHERE s.note_id=due.note_id AND s.hour=due.hour) ORDER BY age-hour DESC LIMIT ?`,
    )
    .all(now, now, limit) as { note_id: string; account: string; url: string; hour: number }[];
}
export function cleanComment(value: string) {
  return value
    .replace(
      /(?:https?:\/\/|www\.)\S+|@[\p{L}\p{N}_·.-]+|[\w.+-]+@[\w.-]+\.[a-z]+|\+?\d[\d -]{6,}\d/giu,
      "",
    )
    .replace(/^\s*回复\s*[^：:]{1,28}[：:]/u, "")
    .trim()
    .slice(0, 40);
}

// Only these product and service terms can be persisted. No arbitrary words leave this function.
export function termCounts(texts: string[]) {
  const terms = [
    "门店",
    "外卖",
    "会员",
    "小程序",
    "价格",
    "优惠券",
    "折扣",
    "排队",
    "库存",
    "补货",
    "返场",
    "周边",
    "挂件",
    "冰箱贴",
    "盲盒",
    "杯套",
    "联名",
    "甜度",
    "酸度",
    "茶味",
    "柠檬",
    "奶盖",
    "少冰",
    "热饮",
  ];
  return terms
    .map((term) => ({ term, count: texts.filter((t) => t.includes(term)).length }))
    .filter((t) => t.count > 0);
}
// Count windows, not posts. No cause inferred when a historical snapshot is absent.
export function windowCounts(db: DatabaseSync, at: string) {
  const row = db
    .prepare(
      `WITH slots(hour) AS (VALUES(24),(72)), targets AS (
 SELECT n.note_id,slots.hour,round((julianday(?)-julianday(n.published_at))*24,6)-slots.hour AS elapsed
 FROM notes n CROSS JOIN slots WHERE account IN ('linlee','ningji','heytea','chagee') AND body<>'' AND push_status NOT LIKE 'skipped_%' AND precision IN ('minute','exact')
 AND julianday(published_at)>=julianday(?)-7 AND julianday(first_seen_at)<=julianday(?))
 SELECT count(*) FILTER(WHERE elapsed>=0 AND elapsed<24) AS due,count(*) FILTER(WHERE elapsed>=24) AS missed FROM targets t
 WHERE NOT EXISTS(SELECT 1 FROM note_snapshots s WHERE s.note_id=t.note_id AND s.hour=t.hour AND julianday(s.at)<=julianday(?))`,
    )
    .get(at, at, at, at) as { due: number; missed: number };
  return { ...row };
}

import { windowCounts } from "../../companions/xhs-watch/src/trend-store.ts";
import { existsSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { previewEnabled } from "./store.ts";

function defaultXhsDbPath() {
  const prod = resolve(process.cwd(), "../jobs/xhs/data/xhs.db");
  if (existsSync(prod) || !previewEnabled()) return prod;
  const demo = resolve(process.cwd(), ".archive-preview/xhs.db");
  return existsSync(demo) ? demo : prod;
}

export type Note = {
  id: string;
  brand: string;
  title: string;
  topic: string;
  at: string;
  excerpt: string;
  tags: string[];
  published: string | null;
  publishedRaw?: string | null;
  precision: string | null;
  status: string;
  photos: number;
  scheduled: boolean;
  known: boolean;
  likes: number | null;
  collects: number | null;
  comments: number | null;
};
export type Sample = { profile: string; brand: string; at: string; raw: string };
export type Run = {
  start: string;
  finish: string | null;
  mode: string;
  ok: number;
  failed: number;
  fresh: number;
  pushed: number;
  problem: number;
};
export type CheckReceipt = {
  finishedAt: string;
  state: "checked" | "partial" | "error";
  totalAccounts: number;
  accountsChecked: number;
  pending: number;
  code?: string | null;
  newNotes: number;
  pushed: number;
};
export function sameCheck(run: Run | null, receipt: CheckReceipt | null) {
  return !!(
    run?.finish &&
    receipt &&
    Math.abs(Date.parse(receipt.finishedAt) - Date.parse(run.finish)) < 30000 &&
    receipt.accountsChecked === run.ok &&
    receipt.newNotes === run.fresh &&
    receipt.pushed === run.pushed
  );
}
export type Board = {
  windows?: { due: number; missed: number };
  quarantined?: number;
  sourcePending?: number;
  receipt?: CheckReceipt;
  scheduled: Run | null;
  latestOther: Run | null;
  sampleCount: number | null;
  opens: number | null;
  quota: number | null;
  notes: Note[];
  samples: Sample[];
  brands: string[];
  end: string;
  asOf: number;
  todayRuns: Run[];
  unreadBrands: Record<string, string[]>;
  guardCount: number | null;
  avatars: Record<string, string>;
  likeDays: { brand: string; date: string; change: number; paired: number; approx: number }[];
  commentDays: { brand: string; date: string; category: string; sentiment: string; n: number }[];
  snapshotDays: {
    brand: string;
    id: string;
    hour: number;
    at: string;
    likes: number | null;
    collects: number | null;
    comments: number | null;
  }[];
  pendingComments: number;
  termDays: { brand: string; date: string; term: string; n: number }[];
};

const topics: [string, RegExp][] = [
  ["联名合作", /联名|联动|跨界|合作伙伴/],
  ["品牌故事", /动画短片|公益|关爱流浪|纪录片|品牌故事/],
  ["明星合作", /星选|新歌|演唱会|代言|大使|体验官|推荐官|品牌挚友|品牌好友/],
  [
    "福利互动",
    /抽奖|抽\d+|征集|宠粉|请喝\d+|抽.{0,6}(送|礼|免单)|福利|免单|互动|评论区|竞猜|送出|请.{0,4}喝茶/,
  ],
  ["周边文创", /周边|徽章|挂件|公仔|毛绒|盲盒|玩偶|杯套|冰箱贴/],
  ["门店活动", /开业|首店|快闪|门店|线下|见面会|打卡/],
  ["产品上新", /上新|新品|回归|上市|新口味|首发|返场|新饮/],
  ["产品风味", /风味|鲜打|浓醇|鲜萃|窨制|拼配|绵密|烘焙/],
  ["节气节日", /立冬|小雪节气|节气小雪|冬至|圣诞|元旦|中秋|端午|春节|七夕|立春|生日|周年/],
];
export function topicFor(title: string, tags: string[]) {
  for (const text of [title, tags.join(" ")]) {
    const match = topics.find(([, words]) => words.test(text));
    if (match) return match[0];
  }
  return "其他选题";
}
let previousBoard: { signature: string; expires: number; board: Board } | undefined;
function signatureOf(file: string, day: string) {
  return [
    day,
    file,
    ...[file, file + "-wal", file + "-journal"].map((name) => {
      const ns = statSync(name, { bigint: true, throwIfNoEntry: false });
      return ns ? [ns.dev, ns.ino, ns.size, ns.ctimeNs, ns.mtimeNs].join(":") : "missing";
    }),
  ].join("/");
}
export function readBrandBoard(end: string, file = defaultXhsDbPath()): Board {
  const signature = signatureOf(file, end);
  if (previousBoard?.signature === signature && Date.now() < previousBoard.expires)
    return { ...previousBoard.board };
  const board = readSnapshot(end, file);
  if (signature === signatureOf(file, end))
    previousBoard = { signature, expires: Date.now() + 180000, board };
  return { ...board };
}
function readSnapshot(end: string, file = defaultXhsDbPath()): Board {
  const db = new DatabaseSync(file, { readOnly: true });
  const until = Date.parse(end + "T00:00:00+08:00") + 86400000;
  const monthStart = new Date(end.slice(0, 7) + "-01T00:00:00Z");
  monthStart.setUTCMonth(monthStart.getUTCMonth() - 1);
  const start = new Date(
    Math.min(until - 60 * 86400000, monthStart.getTime() - 8 * 3600000),
  ).toISOString();
  const stop = new Date(until).toISOString();
  try {
    db.exec("PRAGMA busy_timeout=2500; BEGIN");
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((row) => row.name),
    );
    const hasRuns = tables.has("runs");
    const run = (scheduled: boolean): Run | null => {
      if (!hasRuns) return null;
      const row = db
        .prepare(
          `SELECT started_at AS start,finished_at AS finish, mode, accounts_ok AS ok,accounts_failed AS failed,new_notes AS fresh,pushed, CASE WHEN length(error)>0 THEN 1 ELSE 0 END AS problem FROM runs WHERE mode ${scheduled ? "=" : "<>"} 'scheduled' AND started_at < ? ORDER BY started_at DESC LIMIT 1`,
        )
        .get(stop);
      return row ? ({ ...row } as Run) : null;
    };
    const scheduled = run(true),
      latestOther = run(false);
    const rows = db
      .prepare(
        `SELECT note_id AS id,brand,title,tags,substr(body,1,320) AS excerpt,published_at AS published,published_raw AS publishedRaw,precision,push_status AS status,
        CASE WHEN json_valid(images) THEN json_array_length(images) ELSE 0 END AS photos,
        EXISTS(SELECT 1 FROM notes prior WHERE prior.account=notes.account AND prior.first_seen_at<notes.first_seen_at) AS known,
        ${hasRuns ? "EXISTS(SELECT 1 FROM runs r WHERE r.mode='scheduled' AND notes.first_seen_at BETWEEN r.started_at AND r.finished_at)" : "0"} AS scheduled,first_seen_at AS at,likes,collects,comments FROM notes
      WHERE first_seen_at >= ? AND first_seen_at < ? AND push_status <> 'skipped_baseline' AND body <> '' ORDER BY first_seen_at DESC`,
      )
      .all(start, stop);
    const notes = rows.map(({ tags, ...r }) => ({
      ...r,
      known: Boolean(r.known),
      scheduled: Boolean(r.scheduled),
      tags: JSON.parse(String(tags)),
      topic: topicFor(String(r.title), JSON.parse(String(tags))),
    })) as Note[];
    const hasSamples = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='profile_samples'")
      .get();
    const samples = hasSamples
      ? (db
          .prepare(
            `SELECT profile_id AS profile,brand,at,followers_raw AS raw FROM profile_samples
      WHERE at < ? AND (at >= ? OR (profile_id,at) IN (SELECT profile_id,MAX(at) FROM profile_samples WHERE at < ? GROUP BY profile_id)) ORDER BY at`,
          )
          .all(stop, start, start)
          .map(({ profile, brand, at, raw }) => ({ profile, brand, at, raw })) as Sample[])
      : [];
    const brands = db
      .prepare("SELECT DISTINCT brand FROM notes WHERE first_seen_at < ? ORDER BY brand")
      .all(stop)
      .map((r) => String(r.brand));
    const todayStart = new Date(until - 86400000).toISOString();
    const todayRuns = hasRuns
      ? db
          .prepare(
            `SELECT started_at AS start,finished_at AS finish,mode,accounts_ok AS ok,accounts_failed AS failed,new_notes AS fresh,pushed,CASE WHEN length(error)>0 THEN 1 ELSE 0 END AS problem FROM runs WHERE started_at>=? AND started_at<? ORDER BY started_at DESC`,
          )
          .all(todayStart, stop)
          .map((x) => ({ ...x }) as Run)
      : [];
    const unreadBrands: Record<string, string[]> = {};
    if (hasRuns && tables.has("run_unread_brands")) {
      const rows = db
        .prepare(
          `SELECT r.started_at, m.brand FROM run_unread_brands m JOIN runs r ON r.id=m.run_id
        WHERE (r.started_at>=? AND r.started_at<?) OR r.started_at=? ORDER BY m.brand`,
        )
        .all(todayStart, stop, scheduled?.start ?? "");
      for (const row of rows) (unreadBrands[String(row.started_at)] ??= []).push(String(row.brand));
    }
    const guardCount = hasRuns
      ? Number(
          db
            .prepare(
              "SELECT count(*) n FROM runs WHERE started_at>=? AND started_at<? AND error LIKE '%安全验证%'",
            )
            .get(new Date(until - 7 * 86400000).toISOString(), stop)?.n,
        )
      : null;
    const likeDays = tables.has("note_like_samples")
      ? db
          .prepare(
            `WITH ranked AS (
        SELECT brand,note_id,date(at,'+8 hours') d,likes_raw,
          row_number() OVER (PARTITION BY brand,note_id,date(at,'+8 hours') ORDER BY at DESC) rk FROM note_like_samples WHERE at>=? AND at<?),
      vals AS (SELECT brand,note_id,d,CAST(REPLACE(likes_raw,',','') AS REAL)*CASE WHEN likes_raw LIKE '%万' OR lower(likes_raw) LIKE '%w' THEN 10000 WHEN likes_raw LIKE '%亿' THEN 100000000 ELSE 1 END v,
       (likes_raw LIKE '%万' OR lower(likes_raw) LIKE '%w' OR likes_raw LIKE '%亿') approx FROM ranked WHERE rk=1)
      SELECT b.brand,b.d date,round(sum(b.v-a.v)) change,count(*) paired,max(a.approx OR b.approx) approx FROM vals b JOIN vals a ON a.brand=b.brand AND a.note_id=b.note_id AND a.d=date(b.d,'-1 day') GROUP BY b.brand,b.d ORDER BY b.d`,
          )
          .all(start, stop)
          .map((x) => ({ ...x }) as Board["likeDays"][number])
      : [];
    const commentDays = tables.has("note_comments")
      ? db
          .prepare(
            `SELECT n.brand,date(c.at,'+8 hours') date,c.category,c.sentiment,sum(c.count) n FROM note_comments c JOIN notes n USING(note_id) WHERE c.at>=? AND c.at<? GROUP BY n.brand,date,c.category,c.sentiment`,
          )
          .all(start, stop)
          .map((x) => ({ ...x }) as Board["commentDays"][number])
      : [];
    const snapshotDays = tables.has("note_snapshots")
      ? db
          .prepare(
            `SELECT n.brand,s.note_id id,s.hour,s.at,s.likes,s.collects,s.comments FROM note_snapshots s JOIN notes n USING(note_id) WHERE s.at>=? AND s.at<? ORDER BY s.at`,
          )
          .all(start, stop)
          .map((x) => ({ ...x }) as Board["snapshotDays"][number])
      : [];
    const avatars: Record<string, string> = Object.fromEntries(
      tables.has("brand_avatars")
        ? db
            .prepare("SELECT brand,hash FROM brand_avatars")
            .all()
            .map((a) => [String(a.brand), String(a.hash)])
        : [],
    );
    const termDays = tables.has("comment_terms")
      ? db
          .prepare(
            `SELECT n.brand,date(c.at,'+8 hours') date,t.term,sum(t.count) n FROM comment_terms t JOIN comment_batches c USING(note_id) JOIN notes n USING(note_id) WHERE c.at>=? AND c.at<? AND c.state='done' GROUP BY n.brand,date,t.term`,
          )
          .all(start, stop)
          .map((x) => ({ ...x }) as Board["termDays"][number])
      : [];
    const pendingComments = tables.has("comment_batches")
      ? Number(
          db
            .prepare(
              "SELECT count(*) n FROM comment_batches c JOIN notes n USING(note_id) WHERE c.state='pending' AND julianday(?)-julianday(n.first_seen_at)<7",
            )
            .get(new Date(Math.min(Date.now(), until)).toISOString())?.n,
        )
      : 0;
    return {
      end,
      asOf: Math.min(Date.now(), until - 1),
      windows: tables.has("note_snapshots")
        ? windowCounts(db, new Date(Math.min(Date.now(), until - 1)).toISOString())
        : undefined,
      quarantined: db
        .prepare("PRAGMA table_info(notes)")
        .all()
        .some((c) => c.name === "push_attempts")
        ? Number(
            db
              .prepare(
                "SELECT count(*) n FROM notes WHERE push_status='failed' AND push_attempts>=5",
              )
              .get()?.n,
          )
        : 0,
      sourcePending: tables.has("note_sources")
        ? Number(
            db
              .prepare(
                "SELECT count(*) n FROM notes n LEFT JOIN note_sources s ON s.note_id=n.note_id AND s.account=n.account WHERE n.push_status IN ('pending','failed') AND s.profile IS NULL",
              )
              .get()?.n,
          )
        : undefined,
      todayRuns,
      unreadBrands,
      guardCount,
      likeDays,
      commentDays,
      snapshotDays,
      avatars,
      pendingComments,
      termDays,
      scheduled,
      latestOther,
      sampleCount:
        hasSamples && scheduled?.finish
          ? Number(
              db
                .prepare(
                  "SELECT count(DISTINCT profile_id) AS n FROM profile_samples WHERE at BETWEEN ? AND ?",
                )
                .get(scheduled.start, scheduled.finish)?.n,
            )
          : null,
      opens: tables.has("detail_opens")
        ? Number(db.prepare("SELECT count FROM detail_opens WHERE day=?").get(end)?.count ?? 0)
        : null,
      quota: tables.has("xhs_quota")
        ? ((db.prepare("SELECT daily_limit AS n FROM xhs_quota WHERE id=1").get()?.n as
            | number
            | undefined) ?? null)
        : null,
      notes,
      samples,
      brands: [...new Set([...brands, ...samples.map((s) => s.brand)])],
    };
  } finally {
    db.close();
  }
}

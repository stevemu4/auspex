import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

export type Note = {
  id: string;
  brand: string;
  title: string;
  topic: string;
  at: string;
  excerpt: string;
  tags: string[];
  published: string | null;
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
export function readBrandBoard(
  end: string,
  file = resolve(process.cwd(), "../jobs/xhs/data/xhs.db"),
): Board {
  const db = new DatabaseSync(file, { readOnly: true });
  const until = Date.parse(end + "T00:00:00+08:00") + 86400000;
  const monthStart = new Date(end.slice(0, 7) + "-01T00:00:00Z");
  monthStart.setUTCMonth(monthStart.getUTCMonth() - 1);
  const start = new Date(
    Math.min(until - 30 * 86400000, monthStart.getTime() - 8 * 3600000),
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
        `SELECT note_id AS id,brand,title,tags,substr(body,1,320) AS excerpt,published_at AS published,precision,push_status AS status,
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
    return {
      end,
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
        ? Number(db.prepare("SELECT daily_limit AS n FROM xhs_quota WHERE id=1").get()?.n ?? 0) ||
          null
        : null,
      notes,
      samples,
      brands: [...new Set([...brands, ...samples.map((s) => s.brand)])],
    };
  } finally {
    db.close();
  }
}

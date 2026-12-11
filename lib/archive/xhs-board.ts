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
  likes: number | null;
  collects: number | null;
  comments: number | null;
};
export type Sample = { profile: string; brand: string; at: string; raw: string };
export type Board = { notes: Note[]; samples: Sample[]; brands: string[]; end: string };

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
    const rows = db
      .prepare(
        `SELECT note_id AS id,brand,title,tags,substr(body,1,160) AS excerpt,published_at AS published,first_seen_at AS at,likes,collects,comments FROM notes
      WHERE first_seen_at >= ? AND first_seen_at < ? AND push_status <> 'skipped_baseline' AND body <> '' ORDER BY first_seen_at DESC`,
      )
      .all(start, stop);
    const notes = rows.map(({ tags, ...r }) => ({
      ...r,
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
      WHERE at < ? AND (at >= ? OR at IN (SELECT MAX(at) FROM profile_samples WHERE at < ? GROUP BY profile_id)) ORDER BY at`,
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
      notes,
      samples,
      brands: [...new Set([...brands, ...samples.map((s) => s.brand)])],
    };
  } finally {
    db.close();
  }
}

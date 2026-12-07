import type { Entry, Fields } from "../opportunities/entries.ts";
import type { CalendarEvent } from "../opportunities/events-model.ts";
const reg = (id: string, fields: Fields): Entry => ({ id, version: 0, fields });
const license = "https://wglj.gz.gov.cn/zwgk/xyxxsgs/xzxk/content/post_11122017.html";
const summer = "https://wglj.gz.gov.cn/attachment/8/8056/8056374/10947488.pdf#page=16";
const autumn = "https://wglj.gz.gov.cn/xxgk/bmwj/ywxx/wgl/content/post_11012371.html";
export const venueSeeds = [
  ["gz-aoti", "广东奥林匹克体育中心体育场", "体育场", license],
  ["gz-tianhe", "广州天河体育中心体育场", "体育场", license],
  ["gz-baoneng", "宝能广州国际体育演艺中心", "演艺中心", license],
  [
    "gz-gym",
    "广州体育馆1号馆",
    "体育馆",
    "https://wglj.gz.gov.cn/zwgk/xyxxsgs/xzxk/content/post_10915791.html",
  ],
  [
    "gz-music",
    "广州音乐公园",
    "户外场地",
    "https://huacheng.gz-cmc.com/pages/2026/08/26/f5418613a6b940789f07dfd4c1475003.html",
  ],
  [
    "gz-bay",
    "大湾区文化体育中心",
    "体育场",
    "https://www.gz.gov.cn/attachment/7/7869/7869771/10408713.pdf#page=20",
  ],
].map(([id, name, kind, sourceUrl]) =>
  reg(id, { name, city: "广州", kind, sourceUrl, sourceTitle: "场馆公开资料" }),
);
const showList = [
  [
    "phoenix",
    "gz-aoti",
    "凤凰传奇 · 吉祥如意",
    "06-12 06-13 06-14 06-19 06-20 06-21",
    "https://huacheng.gz-cmc.com/pages/2026/06/07/a9fef284d0db451eaab5602f346efe6f.html",
  ],
  [
    "jolin",
    "gz-aoti",
    "蔡依林 · PLEASURE",
    "08-07 08-08",
    "https://epaper.nfnews.com/m/ipaper/nfrb/html/202608/11/content_10178278.html",
  ],
  ["vae", "gz-aoti", "许嵩 · 安泊猜想", "08-21 08-23", summer],
  [
    "post",
    "gz-aoti",
    "Post Malone · The BIG Stadium Tour",
    "09-13",
    "https://wglj.gz.gov.cn/xxgk/bmwj/ywxx/wgl/content/post_10847904.html",
  ],
  ["silence", "gz-aoti", "汪苏泷 · 明日世界", "10-02 10-03 10-04", autumn],
  [
    "forever",
    "gz-aoti",
    "F◆FOREVER · 恒星之城",
    "10-17 10-18",
    "https://wglj.gz.gov.cn/xxgk/bmwj/ywxx/wgl/content/post_11000077.html",
  ],
  [
    "leehom",
    "gz-aoti",
    "王力宏 · 最好的地方Ⅱ",
    "11-07 11-08",
    "https://wglj.gz.gov.cn/zwgk/xyxxsgs/xzxk/content/post_11082078.html",
  ],
  [
    "stefanie",
    "gz-aoti",
    "孙燕姿 · 就在日落以后",
    "11-27 11-29 12-04 12-06",
    "https://gz.bendibao.com/xiuxian/202693/371910.shtm",
  ],
  ["nicholas", "gz-aoti", "谢霆锋 · 进化", "12-18 12-19 12-20", autumn],
  ["miriam", "gz-tianhe", "杨千嬅 · Live MY LIVE", "08-15 08-16", summer],
  ["jay", "gz-tianhe", "周杰伦 · 时光机嘉年华", "12-04 12-05 12-06", license],
  [
    "angela",
    "gz-tianhe",
    "张韶涵 · 玩家",
    "12-26",
    "https://wglj.gz.gov.cn/gkmlpt/content/10/10968/post_10968082.html",
  ],
];
export const registeredEvents: CalendarEvent[] = showList.map(
  ([id, venueId, title, dates, sourceUrl]) => {
    const days = dates.split(" ").map((d) => "2026-" + d);
    return {
      id: "stage-" + id,
      origin: "public",
      title,
      venueId,
      confirmed: "已确认",
      showDates: days.join(","),
      performer: title.split(" · ")[0],
      city: "广州",
      districts: "天河区",
      kind: "音乐演出",
      startDate: days[0],
      endDate: days.at(-1)!,
      time: "",
      route: "",
      venue: venueSeeds.find((r) => r.id === venueId)!.fields.name,
      audience: "购票观众",
      sourceTitle: "公开场次及场馆记录",
      sourceUrl,
    };
  },
);
export const campaignSeeds = [
  ["water-duck", "六一水枪鸭", "B", "06-01", "", ""],
  ["laroche", "理肤泉合作", "", "06-06", "联名", "理肤泉"],
  ["wampee", "黄皮", "A", "06-17", "纯产品", ""],
  ["goose", "鹅鸭杀", "A", "08-14", "联名", "鹅鸭杀"],
  ["wow", "魔兽世界", "A", "10-16", "联名", "魔兽世界"],
  ["dnf", "橙子 × DNF", "A", "11-05", "联名", "DNF"],
].map(([id, name, level, date, mechanics, ip]) =>
  reg(id, {
    name,
    level,
    launchDate: "2026-" + date,
    scope: "华南大区",
    mechanics,
    ip,
    note: "据经营规格登记；分析范围为本次华南 BI 导出。",
  }),
);

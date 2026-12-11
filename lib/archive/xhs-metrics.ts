import type { Note } from "./xhs-board.ts";

const DAY = 86400000;
export const shDay = (iso: string) =>
  new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 10);
export const ageDays = (end: string, timestamp: string) =>
  (Date.parse(end) - Date.parse(shDay(timestamp))) / DAY;
export function freshness(n: Note, end: string) {
  if (n.status === "skipped_old") return "历史补录";
  if (!n.published || !Number.isFinite(Date.parse(n.published)))
    return n.known && n.scheduled ? "疑似新发 · 待核" : "发布时间待核";
  const age = ageDays(end, n.published);
  if (age < 0) return "发布时间待核";
  if (age >= 7 && Date.parse(n.at) - Date.parse(n.published) > 72 * 3600000) return "历史补录";
  return age < 7 ? "本周新发" : age < 14 ? "近期参考" : "往期笔记";
}
export function captureHours(n: Note) {
  if (!n.published || !["exact", "minute"].includes(n.precision || "")) return null;
  const h = (Date.parse(n.at) - Date.parse(n.published)) / 3600000;
  return Number.isFinite(h) && h >= 0 ? h : null;
}
export function interaction(n: Note) {
  return n.likes == null || n.collects == null || n.comments == null
    ? null
    : n.likes + n.collects + n.comments;
}
export function comparableRatios(notes: Note[], end: string) {
  const groups = new Map<string, Note[]>();
  const scores = new Map<string, number>();
  for (const n of notes) {
    const h = captureHours(n);
    if (
      h === null ||
      h < 6 ||
      h > 72 ||
      interaction(n) === null ||
      !n.published ||
      ageDays(end, n.published) < 0 ||
      ageDays(end, n.published) >= 30 ||
      freshness(n, end) === "历史补录"
    )
      continue;
    const k = n.brand + (h <= 24 ? "/6-24" : "/24-72");
    const group = groups.get(k) ?? [];
    group.push(n);
    groups.set(k, group);
  }
  for (const rows of groups.values()) {
    if (rows.length < 4) continue;
    const sorted = rows.slice().sort((a, b) => interaction(a)! - interaction(b)!);
    const middle = Math.floor((rows.length - 1) / 2);
    sorted.forEach((n, i) => {
      const other = (j: number) => interaction(sorted[j >= i ? j + 1 : j])!;
      const baseline =
        rows.length % 2 === 0 ? other(middle) : (other(middle - 1) + other(middle)) / 2;
      if (baseline > 0) scores.set(n.id, interaction(n)! / baseline);
    });
  }
  return scores;
}
const rules: [string, RegExp][] = [
  ["领取攻略", /攻略|解答|怎么领|兑换|指南|Q&A/i],
  ["联名合作", /联名|联动|跨界/],
  ["城市限定", /区域限定|城市限定|本地限定/],
  ["周边文创", /周边|公仔|挂件|徽章|盲盒|玩偶|杯套/],
  ["福利互动", /抽奖|征集|投票|评论区/],
  ["价格优惠", /优惠券|折扣|实付|\d+元/],
  ["冷热喝法", /热饮|热柠|暖饮|热着喝/],
  ["产品风味", /口感|风味|草莓|蛋糕|提拉米苏/],
  ["门店活动", /门店|快闪|开业/],
  ["产品上新", /新品|上新|回归|上市/],
];
export function signals(n: Note) {
  const text = [n.title, ...n.tags, n.excerpt].join(" ");
  return [...new Set([...rules.filter(([, re]) => re.test(text)).map(([k]) => k), n.topic])];
}
export function followerNumber(raw: string) {
  const m = raw.replaceAll(",", "").match(/^(\d+(?:\.\d+)?)(万|亿|w)?$/i);
  return m ? Number(m[1]) * (m[2] === "亿" ? 1e8 : m[2] ? 1e4 : 1) : null;
}
export function fanChange(first: string, last: string) {
  const a = followerNumber(first),
    b = followerNumber(last);
  if (a === null || b === null) return "主页仅显示下限或缺数，涨跌待确认";
  if (a === b) return "主页显示值持平";
  if (/[万亿w]/i.test(first + last)) return "主页显示值从 " + first + " 变为 " + last;
  return (b > a ? "增加 " : "减少 ") + Math.abs(b - a).toLocaleString("zh-CN") + " 人";
}

export function displayRange(raw: string) {
  const n = followerNumber(raw);
  if (n === null) return null;
  const unit = raw.match(/(亿|万|w)$/i)?.[1];
  if (!unit) return { value: n, low: n, high: n };
  const digits = raw.match(/\.(\d+)/)?.[1].length ?? 0;
  const step = Math.max(1, (unit === "亿" ? 1e8 : 1e4) / 10 ** digits);
  // Envelope covers rounding to nearest and truncation until the platform rule is confirmed.
  return { value: n, low: Math.max(0, Math.ceil(n - step / 2)), high: Math.ceil(n + step) - 1 };
}

export function precisionChange(first: string, last: string) {
  const a = displayRange(first),
    b = displayRange(last);
  if (!a || !b) return null;
  const step = (raw: string) => {
    const unit = raw.match(/(亿|万|w)$/i)?.[1];
    return unit
      ? Math.max(1, (unit === "亿" ? 1e8 : 10000) / 10 ** (raw.match(/\.(\d+)/)?.[1].length ?? 0))
      : 1;
  };
  const sa = step(first),
    sb = step(last);
  const delta = b.value - a.value;
  const low = Math.min(
    b.value - (a.value + sa - 1),
    Math.max(0, Math.ceil(b.value - sb / 2)) - (Math.ceil(a.value + sa / 2) - 1),
  );
  const high = Math.max(
    b.value + sb - 1 - a.value,
    Math.ceil(b.value + sb / 2) - 1 - Math.max(0, Math.ceil(a.value - sa / 2)),
  );
  return { delta, low, high };
}

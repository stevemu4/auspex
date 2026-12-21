import type { Note } from "./xhs-board.ts";
import { ageDays, captureHours, freshness, signals } from "./xhs-metrics.ts";

export function pitchWeek(day: string) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export const assets = {
  merch: "已确认周边和领取规则",
  store: "门店可拍",
  product: "有对应在售饮品",
  coupon: "优惠券已生效",
  city: "有城市限定档期",
};
export type Asset = keyof typeof assets;
type Angle = { title: string; audience: string; steps: string[]; needs: Asset[]; metric: string };
function angleFor(n: Note, tags: string[]): Angle {
  const has = (s: string) => tags.includes(s);
  const title = n.title;
  if (has("领取攻略") && !/区域限定|城市限定/.test(title)) {
    const qa = /答|问|Q&A/i.test(title + " " + n.excerpt);
    return {
      title: qa ? "领林里鸭前，店员最常被问到哪三件事？" : "第一次领林里鸭，从哪一步开始？",
      audience: "准备到店领取周边的人",
      needs: ["merch", "store"],
      steps: qa
        ? [
            "用店员实际收到的一句领取问题开场。",
            "店员在柜台分别演示门店、时间、领取凭证怎么确认。",
            "把三条答案合成最后一张可收藏的图卡。",
          ]
        : [
            "拍出周边实物和真实领取入口。",
            "跟拍顾客从选店到领走的完整过程，圈出容易漏的一步。",
            "结尾附规则生效时间和余量查询方式。",
          ],
      metric: "记录发布后的收藏数；整理仍反复出现的领取问题。",
    };
  }
  if (has("城市限定"))
    return {
      title: "这座城市的限定周边，藏了哪个本地细节？",
      audience: "本地常客和收集城市周边的人",
      needs: ["city", "merch"],
      steps: [
        "用当地人熟悉的图案或地点出一道猜城市的小题。",
        "开箱拍设计细节，与经授权的本地素材逐一对照。",
        "列出适用城市、参与门店和实际领取条件。",
      ],
      metric: "查看收藏及有关城市、门店的提问。",
    };
  if (has("周边文创") || has("联名合作"))
    return {
      title: has("福利互动")
        ? "林里鸭返图征集：你把它放在哪里？"
        : "林里鸭到了手里，哪种摆法最实用？",
      audience: "已经领到周边或正考虑领取的顾客",
      needs: ["merch"],
      steps: [
        "拍真实周边的大小和手感。",
        "在工位和随身包里各试一次，给出实际使用场景。",
        "邀请读者晒自己的摆法，二次使用前确认授权。",
      ],
      metric: "记录评论数和可获授权的用户返图。",
    };
  if (has("价格优惠"))
    return {
      title: "这张券点哪杯最清楚？跟一次真实结算",
      audience: "想用券的新客",
      needs: ["coupon"],
      steps: [
        "拍下优惠券的门槛和有效期。",
        "从选店、选杯到结算录一遍。",
        "定格实付金额，标出不适用的情形。",
      ],
      metric: "对照近期用券说明的收藏量，核销另从门店后台复盘。",
    };
  if (has("冷热喝法") || has("产品风味") || has("产品上新"))
    return {
      title: has("冷热喝法")
        ? "同一杯柠檬茶，冷喝热喝差在哪？"
        : "第一口到底像什么？让两位顾客先盲猜",
      audience: "在菜单前犹豫的顾客",
      needs: ["product", "store"],
      steps: has("冷热喝法")
        ? [
            "选同款确认支持的两种温度。",
            "同一机位分别记录柠檬香、茶味和酸感。",
            "让两位试喝者各选一杯并说理由。",
          ]
        : [
            "拍清在售新品的原料和实物。",
            "请两位试喝者各用一个熟悉的味道描述第一口。",
            "揭晓产品后，保留两种不同的感受。",
          ],
      metric: "记录真正描述口感的反馈，评论内容由运营复核。",
    };
  if (has("门店活动") || has("福利互动"))
    return {
      title: "到店怎么玩？跟店员走一遍",
      audience: "打算参与活动的人",
      needs: ["store"],
      steps: ["从门店入口拍到活动位置。", "演示一个真实参与动作。", "标注参与时间和限制条件。"],
      metric: "记录收藏数与围绕参与方式的提问。",
    };
  return { title: "", audience: "", needs: [], steps: [], metric: "" };
}
function eventKey(n: Note) {
  const tag = n.tags.find((t) => t.length >= 4 && t !== "品牌联名" && /联名|联动/.test(t));
  const quoted = n.title.match(/[「《“]([^」》”]{2,20})[」》”]/)?.[1];
  return n.brand + "/" + (tag ?? quoted ?? n.id);
}
export function buildPitches(
  notes: Note[],
  end: string,
  confirmed: Asset[],
  scores: Map<string, number>,
) {
  const peers = notes
    .filter((n) => n.brand !== "林里")
    .map((n) => ({ n, tags: signals(n), kind: freshness(n, end) }));
  const recent = peers.filter((p) => p.kind === "本周新发" || p.kind === "近期参考");
  const groups = new Map<string, typeof recent>();
  for (const p of peers.filter(
    (p) => p.kind === "本周新发" || (p.kind === "疑似新发 · 待核" && ageDays(end, p.n.at) < 3),
  )) {
    const angle = angleFor(p.n, p.tags);
    if (!angle.title) continue;
    const group = groups.get(angle.title) ?? [];
    group.push(p);
    groups.set(angle.title, group);
  }
  const cards = [...groups.values()]
    .map((group) => {
      group.sort(
        (a, b) =>
          (b.n.published ?? "").localeCompare(a.n.published ?? "") || b.n.at.localeCompare(a.n.at),
      );
      const { n, tags } = group[0],
        angle = angleFor(n, tags);
      const primary = tags[0];
      const sameEvent = recent.filter((p) => eventKey(p.n) === eventKey(n)).length;
      const refs = [
        n,
        ...group.slice(1).map((p) => p.n),
        ...recent
          .filter(
            (p) =>
              angleFor(p.n, p.tags).title === angle.title ||
              (tags.includes("领取攻略") &&
                p.tags.includes("领取攻略") &&
                /周边|领取/.test(p.n.title)),
          )
          .map((p) => p.n),
      ];
      const distinct = [...new Map(refs.map((ref) => [ref.id, ref])).values()];
      const count = new Set(
        distinct
          .filter((ref) => !freshness(ref, end).includes("待核") && ref.status === "ok")
          .map((ref) => ref.brand),
      ).size;
      const signal =
        (scores.get(n.id) ?? 0) >= 1.5
          ? "互动高于同品牌可比样本"
          : captureHours(n) !== null && captureHours(n)! < 6
            ? "采集时不足 6 小时，互动尚早"
            : "互动仅供观察";
      const missing = angle.needs.filter((k) => !confirmed.includes(k));
      const form = [
        "现场解答",
        "问答",
        "攻略",
        "开箱",
        "返图",
        "征集",
        "投票",
        "盲测",
        "测评",
      ].find((word) => n.title.includes(word));
      const action = tags.includes("领取攻略")
        ? "把活动规则拆成可跟着做的步骤"
        : tags.includes("城市限定")
          ? "把本地元素做进限定周边"
          : tags.includes("福利互动")
            ? "邀请顾客实际参与活动"
            : tags.includes("产品上新")
              ? "用新品做了具体示范"
              : "围绕" + primary + "给出了实物或活动参考";
      const because =
        n.brand +
        action +
        (form ? "，采用「" + form + "」形式" : "") +
        (n.photos ? "，原帖 " + n.photos + " 图" : "");
      const eligible =
        !missing.length &&
        n.status === "ok" &&
        !freshness(n, end).includes("待核") &&
        (count >= 2 || (scores.get(n.id) ?? 0) >= 1.5);
      return {
        ...angle,
        ref: n,
        refs: distinct,
        signal,
        primary,
        count,
        missing,
        sameEvent,
        eligible,
        because,
        so: angle.steps[0],
        decision: missing.length ? "等条件" : eligible ? "本周执行" : "先观察",
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        a.missing.length - b.missing.length ||
        b.count - a.count ||
        b.ref.at.localeCompare(a.ref.at),
    );
  for (const card of cards.filter((c) => c.eligible).slice(3)) card.decision = "先观察";
  const cases = peers
    .filter((p) => p.kind === "历史补录" && ageDays(end, p.n.at) < 7)
    .map((p) => ({
      ref: p.n,
      idea: p.tags.includes("城市限定")
        ? "等城市限定档期确认，拍一次本地文化开箱"
        : angleFor(p.n, p.tags).title,
    }))
    .filter((p) => p.idea);
  const clues = peers.filter((p) => p.kind.includes("待核"));
  return { cards, cases, clues };
}

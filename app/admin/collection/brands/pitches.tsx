import { useState } from "react";
import type { Note } from "../../../../lib/archive/xhs-board";
type Angle = {
  title: string;
  format: string;
  match: RegExp;
  reason: string;
  steps: string;
  metric: string;
  when: string;
  signal: "collects" | "comments";
};
const angles: Angle[] = [
  {
    title: "想领林里鸭，进店前先看这三格",
    format: "收藏图卡",
    match: /攻略|Q&A|领取指南|兑换指南/i,
    reason: "把领取规则单独做成一张能转给朋友的图，测试它是否比单张周边海报更方便保存。",
    steps:
      "封面拍鸭子实物。第二张只写三格：哪几家店有、怎样领、扑空前去哪查。让门店同事按图试走一次。",
    metric: "发布满 48 小时，对比林里近期周边官宣的同期每千曝光收藏数。",
    when: "有已确认的周边档期和门店规则时",
    signal: "collects",
  },
  {
    title: "闭眼喝第一口，你猜是草莓糖，还是刚切开的草莓？",
    format: "盲尝短视频",
    match: /草莓奶油蛋糕|提拉米苏|喝起来像|喝的.{0,3}蛋糕/,
    reason:
      "竞品用熟悉的食物解释饮品口感。林里可以用两种具体的味觉联想，让观众先猜，再看真实反应。",
    steps:
      "用经确认在售的草莓款。先收两位试喝者的第一反应，再揭杯名。保留不同答案，结尾请喝过的人用一个食物来形容。",
    metric: "发布满 48 小时，统计真正描述味道的评论数，再与最近的新品介绍比较。",
    when: "草莓款在售且能安排真实试喝时",
    signal: "comments",
  },
  {
    title: "同一杯柠檬茶，一冷一热，第一口差在哪？",
    format: "门店对照实拍",
    match: /热饮|热柠|暖饮|热着喝/,
    reason: "竞品已经在讲热饮。林里可以替正在点单的人试一次冷、热两种喝法，把话题落到具体选择。",
    steps:
      "同一镜头拍两杯，请店员和顾客各试一次，分别描述柠檬香、茶味和酸感。末页写明本次杯型、温度和可选门店。",
    metric: "发布满 48 小时，记录评论里明确选择冷杯或热杯的人数，并归纳他们给出的理由。",
    when: "同款确实提供冷热两种出品时",
    signal: "comments",
  },
  {
    title: "第一次点林里，今天这张券怎么用最清楚？",
    format: "点单演示",
    match: /\d+(?:\.\d+)?元|优惠券|折扣券/,
    reason: "价格信息能吸引注意，读者还需要知道自己能否用、点哪杯和最终付多少。",
    steps: "选一张已生效的优惠券，从选店到结算录一遍。把适用时段、杯型和实付放在同一页。",
    metric: "比较发出后 48 小时与上一条优惠说明的每千曝光收藏数。",
    when: "有已生效且可核对的优惠时",
    signal: "collects",
  },
  {
    title: "林里鸭从杯边到工位，你把它放哪儿了？",
    format: "周边实拍与征集",
    match: /周边|公仔|挂件|徽章|盲盒/,
    reason: "用竞品的周边内容作参照，把视角转向顾客拿到周边后的真实用法。",
    steps: "先拍三个真实摆放位置，结尾邀请大家晒自己的摆法。下一篇挑经授权的照片整理成小图册。",
    metric: "记录一周内收到的有效投稿数和可获授权用于下一篇的照片数。",
    when: "已有发放过的林里鸭周边和可拍实物时",
    signal: "comments",
  },
];
export function TopicPitches({
  notes,
  onInspect,
}: {
  notes: Note[];
  onInspect: (n: Note) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const used = new Set<string>();
  const collectDay = (n: Note) => Math.floor((Date.parse(n.at) + 8 * 3600000) / 86400000);
  const picks = angles
    .flatMap((angle) => {
      const candidates = notes.filter(
        (n) =>
          n.brand !== "林里" &&
          !used.has(n.id) &&
          angle.match.test(n.title) &&
          n[angle.signal] !== null,
      );
      // New collection days take precedence; within one day use the relevant interaction signal.
      const ref = candidates.sort(
        (a, b) =>
          collectDay(b) - collectDay(a) ||
          b[angle.signal]! - a[angle.signal]! ||
          b.at.localeCompare(a.at),
      )[0];
      if (!ref) return [];
      used.add(ref.id);
      return [{ angle, ref }];
    })
    .sort((a, b) => collectDay(b.ref) - collectDay(a.ref))
    .slice(0, 3);
  return (
    <section className="xb-panel pitches">
      <header className="panel-title">
        <div>
          <h2>给林里的选题建议</h2>
          <p>优先匹配最近收录日的竞品原帖，同日按收藏或评论选取参考。</p>
        </div>
      </header>
      {picks.length === 0 && (
        <p className="empty">当前筛选没有匹配的竞品参考帖。可切换至全部品牌或扩大到 30 天。</p>
      )}
      {picks.map(({ angle, ref }, i) => {
        const open = expanded === null ? i === 0 : expanded === angle.title;
        return (
          <article key={angle.title}>
            <button
              className="pitch-head"
              aria-expanded={open}
              onClick={() => setExpanded(open ? "" : angle.title)}
            >
              <small>{angle.format}</small>
              <strong>{angle.title}</strong>
              <span aria-hidden>{open ? "−" : "+"}</span>
            </button>
            {open && (
              <div className="pitch-body">
                <p>{angle.reason}</p>
                <dl>
                  {[
                    ["适用条件", angle.when],
                    ["制作方法", angle.steps],
                    ["复盘指标", angle.metric],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                <button className="pitch-source" onClick={() => onInspect(ref)}>
                  参考原帖 · {ref.brand}《{ref.title}》<br />
                  <small>
                    采集时{angle.signal === "collects" ? "收藏" : "评论"}{" "}
                    {ref[angle.signal]?.toLocaleString("zh-CN")} · 查看摘录 ↗
                  </small>
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}

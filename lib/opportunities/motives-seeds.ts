import {
  linkMotiveCase,
  type MotiveEntry,
  type MotiveFields,
  type VisibleMotiveCase,
} from "./motives-data.ts";
type PublishedMotive = { id: string; referenceId?: string; fields: MotiveFields };
const julyInterview = {
  sourceTitle: "咖门 · 林里小黄鸭采访（梅花网转载）",
  sourceUrl: "https://www.meihua.info/article/5898144144294912",
  sourceDate: "2024-07-24",
};
const decemberReport = {
  sourceTitle: "重庆晚报 · 消费周刊（4–5 版）",
  sourceUrl:
    "https://epaper.cqdsrb.com.cn/m/att/202412/24/d08a721b-d645-47e3-8e53-ea252154f512.pdf#page=1",
  sourceDate: "2024-12-24",
};
export const publishedMotives: readonly PublishedMotive[] = [
  {
    id: "10290e71-7fea-4277-b36b-882d5a5eb36d",
    referenceId: "LL-24-d7667827",
    fields: {
      brand: "林里",
      topic: "主动换鸭",
      status: "活动规则",
      title: "带手里的鸭去北京换新",
      fact: "11 月 30 日，北京朝阳合生汇的「鸭鸭宇宙」把换鸭和创作放进同一场快闪。参与者可在换新区按活动规定的兑换比例换鸭，也可到创作区做 DIY。",
      interpretation:
        "换鸭可能让手里已有鸭子的人再来一次。可在换鸭台分别记录旧鸭来源、参与人次，以及换鸭当天是否另有下单。",
      sourceTitle: "SocialBeta · 林里「鸭鸭宇宙」北京快闪",
      sourceUrl: "https://socialbeta.com/campaign/23332",
      sourceDate: "2024-12-05",
    },
  },
  {
    id: "d5641b55-d5c6-4bdb-b9d6-7a8b313b35e2",
    fields: {
      brand: "林里",
      topic: "主动换鸭",
      status: "复访意愿",
      title: "想换到大鸭的人先到群里问货",
      fact: "咖门采访的收藏者提到，为了换到大鸭，加入多个门店群打听到货时间和颜色。报道记录了问货意愿，未跟踪这些询问最终带来多少次到店。",
      interpretation:
        "可以让顾客登记想换的颜色，到货时发一次通知，分别统计收到通知、到店兑换和当日消费的人数。",
      ...julyInterview,
    },
  },
  {
    id: "9ad92fa8-deed-4279-8022-2931aaa22161",
    fields: {
      brand: "林里",
      topic: "晒收藏",
      status: "行为观察",
      title: "收藏者把不同造型放在一起展示",
      fact: "Morketing 展示了一位收藏者放在工位上的多只林里小鸭，并记录了社交平台上消费者晒鸭、比较不同造型的留言。报道未追踪发帖者之后的购买。",
      interpretation:
        "可测试一张能标记已收款式的展示卡，观察有多少人愿意自发晒收藏、回来补上下一款。两项行为应分别计数。",
      sourceTitle: "Morketing · 林里小鸭收藏现象",
      sourceUrl: "https://www.morketing.com/detail/26224",
      sourceDate: "2024-07-11",
    },
  },
  {
    id: "fd298cd2-d280-44d5-86da-1bb1290b6304",
    referenceId: "NX-24-f3f6ef4f",
    fields: {
      brand: "奈雪的茶",
      topic: "跨店",
      status: "行为观察",
      title: "为集齐六款变色杯，她跑了福州多家店",
      fact: "重庆晚报采访的一位福州消费者自述，为收集奈雪《美少女战士》六款变色杯，她跑了多家门店，还每天致电询问补货。报道记录的是这一位收藏者的经历。",
      interpretation:
        "门店库存的可见程度可能影响跨店成本。可询问到店者上一站在哪里、为何转店，再核对本店最终有没有交付目标款。",
      ...decemberReport,
    },
  },
  {
    id: "6812013e-83c0-41bd-90e5-4e2996bfee05",
    referenceId: "LL-25-e38bceee",
    fields: {
      brand: "林里",
      topic: "盲抽",
      status: "活动规则",
      title: "同一套餐随机开出八派萌鸭之一",
      fact: "5 月 16 日上线的《燕云十六声》联名将八派萌鸭做成盲盒。指定套餐含随机门派鸭，并有随机食材成就卡。来源介绍了抽取方式，未披露重复购买人数。",
      interpretation:
        "第一次抽到非目标门派后，有人可能想交换，也有人会放弃。可将换款、再次购买和停止参与作为三种不同反馈。",
      sourceTitle: "SocialBeta · 林里与《燕云十六声》联名",
      sourceUrl: "https://socialbeta.com/campaign/24881",
      sourceDate: "2025-05-20",
    },
  },
  {
    id: "3b185e4c-9a9d-4c0c-ba0e-c2659ab1d9a1",
    referenceId: "LL-25-870d4ad1",
    fields: {
      brand: "林里",
      topic: "跨店",
      status: "活动规则",
      title: "想拿功法挂件，需要先选对主题门店",
      fact: "《画江湖之不良人》官方公布了 295 家主题店，其中 30 家 PRO 主题店另设打卡赠挂件活动。清单说明门店权益有差别，未公布顾客是否为挂件跨店。",
      interpretation:
        "可在门店清单上分别标注专属款与库存；向领到挂件者询问是否专程改店，判断这项权益能否吸引额外到访。",
      sourceTitle: "画江湖之不良人官方微博 · 联名主题门店及活动说明",
      sourceUrl: "https://www.sina.cn/news/detail/5203590014306802.html",
      sourceDate: "2025-08-25",
    },
  },
  {
    id: "eaa23e1d-b993-4a05-aa8b-4261e3679307",
    fields: {
      brand: "喜茶",
      topic: "缺货与错发",
      status: "参与阻力",
      title: "宠物围巾和毛绒杯包在一家店半天售完",
      fact: "杭州走访中，一家喜茶门店的工作人员表示，宠物围巾和毛绒杯包在活动首日上午已售完，该店没有补货计划。这是受访门店的库存情况。",
      interpretation:
        "在下单前显示赠品余量，并允许顾客选择缺货提醒。可以记录看过缺货提示后仍下单、改店或订阅到货通知的人数。",
      sourceTitle: "潮新闻走访 · 杭州网转载",
      sourceUrl: "https://jrsh.hangzhou.com.cn/content/2024-12/11/content_8824586.html",
      sourceDate: "2024-12-11",
    },
  },
  {
    id: "c50ab514-5d4c-4c6a-b0a2-0412b5b769bf",
    referenceId: "LL-24-a7fdee7c",
    fields: {
      brand: "林里",
      topic: "缺货与错发",
      status: "参与阻力",
      title: "买联名饮品后，顾客反映拿错了鸭",
      fact: "有关《欢迎来到我身边》联动的报道记录了消费者反馈，有人拿到的鸭与本次联名不符。报道未核实具体原因或涉及门店数。",
      interpretation:
        "可让点单页与交付台共用一张当期款式图，并登记错发反馈、是否补领及补领等待时间。",
      sourceTitle: "毒眸 ·《新茶饮联名大战》（新浪科技转载）",
      sourceUrl: "https://finance.sina.com.cn/tech/roll/2024-09-26/doc-incqnrnt1861417.shtml",
      sourceDate: "2024-09-26",
    },
  },
  {
    id: "a21b71a3-c2d8-40bf-8596-95f712d98b91",
    referenceId: "NX-24-f8baddda",
    fields: {
      brand: "奈雪的茶",
      topic: "盲抽",
      status: "参与阻力",
      title: "消费者反馈抽到四个相同角色",
      fact: "毒眸整理奈雪《哈利·波特》联名的消费反馈时，记录了有人反映抽到四个邓布利多。报道没有列出这位顾客的订单数或实际抽取概率。",
      interpretation:
        "可在现场提供重复款交换，并询问顾客想换的角色。对照交换成功与未成功两组的后续到店情况，检验重复款会不会使人退出。",
      sourceTitle: "毒眸 ·《新茶饮联名大战》（新浪科技转载）",
      sourceUrl: "https://finance.sina.com.cn/tech/roll/2024-09-26/doc-incqnrnt1861417.shtml",
      sourceDate: "2024-09-26",
    },
  },
];

// Keep the full research catalogue on the server. Only these projected rows reach the browser.
export function motiveRecords(
  cases: readonly VisibleMotiveCase[],
  showPublic: boolean,
): MotiveEntry[] {
  const byReference = new Map<string, VisibleMotiveCase>();
  for (const item of cases) {
    if (item.referenceId) byReference.set(item.referenceId, item);
    if (item.imported?.externalId && item.imported.datasetId === "auspex-tea-history-2024-2025")
      byReference.set(item.imported.externalId, item);
    byReference.set(item.id, item);
  }
  const visible: MotiveEntry[] = [];
  for (const record of publishedMotives) {
    const linkedCase = linkMotiveCase(
      record.referenceId ? byReference.get(record.referenceId) : undefined,
    );
    if (showPublic || linkedCase)
      visible.push({ id: record.id, fields: record.fields, linkedCase, team: false });
  }
  return visible;
}

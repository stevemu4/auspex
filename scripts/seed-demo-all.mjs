/**
 * Seeds a comprehensive, 100% anonymized new-tea-beverage demo dataset strictly
 * inside `.archive-preview/` so local development (`npm run preview:full`) can
 * exercise every module (Archive, Calendar, Compare, Ask, Merch, Packaging 2.0,
 * XHS Brand Board, Collection, Opportunities) without ever touching or polluting
 * production datasets.
 */
import { indexFingerprint, indexSchema } from "../lib/packaging/fingerprint.ts";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository, digest } from "../lib/archive/repository.ts";
import { Store as XhsStore } from "../companions/xhs-watch/src/store.ts";
import { CollectionStore } from "../lib/collection/state.ts";

const ROOT = ".archive-preview";
const OWNER = "local-preview";

const store = new FileObjectStore(ROOT);
const repo = new BlobCaseRepository(store, OWNER);
const now = "2026-12-23T04:00:00.000Z";

const brands = [
  { id: "demo-ny", name: "柠野", category: "柠檬茶", aliases: ["柠野手打柠檬茶"] },
  { id: "demo-sw", name: "山雾茶社", category: "国风奶茶", aliases: ["山雾"] },
  { id: "demo-qg", name: "青果集", category: "鲜果茶", aliases: ["青果集茶饮"] },
  { id: "demo-zj", name: "昼间咖啡", category: "咖啡", aliases: ["昼间"] },
  { id: "demo-cx", name: "茶叙东方", category: "轻乳茶", aliases: ["茶叙"] },
  { id: "demo-yd", name: "云朵果茶", category: "鲜果茶", aliases: ["云朵"] },
];

for (const b of brands) {
  await repo.putBrand({ ...b, createdAt: now, updatedAt: now });
}

const campaigns = [
  {
    id: "demo-case-01",
    brand: brands[0],
    type: "联名",
    title: "× 独立插画「冬日青柚社」联名双杯企划",
    ip: { name: "冬日青柚社", kind: "艺术插画" },
    start: "2026-12-04",
    end: "2026-12-28",
    product: "手打青柚冰柠茶、桂花蜜柚热饮",
    mechanic: "购联名双杯套餐（¥39）赠限定手绘双杯保温袋 + 植绒徽章 1 枚",
    threshold: "¥39 双杯套餐",
    packaging: "覆铝膜宽底双杯保温袋（手绘青柚插画+烫金徽标）、700ml 磨砂PP杯身、异形模切柚叶杯套",
    merch: ["限定双杯保温袋", "植绒青柚徽章", "异形杯套"],
    platforms: ["小红书", "微信小程序", "线下主题店"],
    scope: "全国一二线核心商圈 320 家门店",
    events: [
      { label: "官宣联名视觉与包装剧透", kind: "官宣", date: "2026-12-02", status: "recorded" },
      {
        label: "联名双杯套餐与包材正式上线",
        kind: "上线",
        date: "2026-12-04",
        end: "2026-12-28",
        status: "recorded",
      },
      {
        label: "华南 6 城快闪主题店打卡换贴纸",
        kind: "线下",
        date: "2026-12-12",
        end: "2026-12-20",
        status: "recorded",
      },
    ],
  },
  {
    id: "demo-case-02",
    brand: brands[1],
    type: "联名",
    title: "× 博物馆「宋韵青瓷」非遗冬茶季",
    ip: { name: "宋韵青瓷特展", kind: "文旅文博" },
    start: "2026-12-08",
    end: "2027-01-05",
    product: "青瓷龙井轻乳茶、焙火岩茶拿铁",
    mechanic: "单杯¥22享青瓷主题纸杯；购¥42礼遇双杯得烫金特种纸手提袋与青瓷书签",
    threshold: "¥42 双杯礼遇",
    packaging: "天青色特种艺术纸双杯纸袋（烫哑金+击凸冰裂纹）、双层隔热中空纸杯、浮雕压纹杯套",
    merch: ["烫金冰裂纹纸袋", "青瓷金属书签", "非遗香囊挂件"],
    platforms: ["微博", "小红书", "微信公众号"],
    scope: "全国门店同步",
    events: [
      { label: "博物馆联名海报预热", kind: "预热", date: "2026-12-06", status: "recorded" },
      {
        label: "宋韵青瓷系列全国上市",
        kind: "上线",
        date: "2026-12-08",
        end: "2027-01-05",
        status: "recorded",
      },
    ],
  },
  {
    id: "demo-case-03",
    brand: brands[2],
    type: "新品",
    title: "「红颜草莓瀑布」冬日限定鲜果季",
    ip: undefined,
    start: "2026-12-10",
    end: "2027-01-15",
    product: "满杯红颜草莓芝士、草莓白桃气泡茶",
    mechanic: "上新首周买一赠一券；购任意 2 杯草莓系列赠草莓造型毛绒杯套",
    threshold: "购 2 杯鲜果茶（约 ¥38）",
    packaging: "高透PET大杯身（丝印白描草莓暗纹）、草莓粉磨砂手提袋、局部UV草莓杯贴",
    merch: ["草莓毛绒杯套", "粉色手提纸袋", "透明PET果茶杯"],
    platforms: ["抖音直播", "小红书", "美团外卖"],
    scope: "全国门店（除部分景区店）",
    events: [
      { label: "抖音直播间剧透草莓瀑布", kind: "预热", date: "2026-12-08", status: "recorded" },
      {
        label: "红颜草莓系列正式开售",
        kind: "上线",
        date: "2026-12-10",
        end: "2027-01-15",
        status: "recorded",
      },
    ],
  },
  {
    id: "demo-case-04",
    brand: brands[3],
    type: "联名",
    title: "× 动画《星轨巡游》圣诞跨年联动",
    ip: { name: "星轨巡游", kind: "动漫二次元" },
    start: "2026-12-15",
    end: "2027-01-03",
    product: "焦糖海盐星轨拿铁、太妃榛果热巧",
    mechanic: "购¥36联名双杯赠镭射人物徽章盲抽 1 枚 + 联名牛皮纸袋；购¥58礼盒赠限定保温杯",
    threshold: "¥36 盲抽双杯 / ¥58 礼盒",
    packaging: "深蓝星空镭射覆膜礼盒、复古原色牛皮纸双杯袋（黑色网点印刷）、烫银星轨纸杯与杯盖塞",
    merch: ["镭射角色徽章", "星空礼盒包装", "牛皮纸联名纸袋"],
    platforms: ["B站", "小红书", "小程序"],
    scope: "全国 480 家门店",
    events: [
      { label: "B站与小红书同步官宣联动PV", kind: "官宣", date: "2026-12-12", status: "recorded" },
      {
        label: "第一弹联名套餐与盲抽上线",
        kind: "上线",
        date: "2026-12-15",
        end: "2026-12-24",
        status: "recorded",
      },
      {
        label: "圣诞加推第二弹限定保温袋",
        kind: "加推",
        date: "2026-12-25",
        end: "2027-01-03",
        status: "planned",
      },
    ],
  },
  {
    id: "demo-case-05",
    brand: brands[4],
    type: "节点",
    title: "冬至「围炉暖茶」小红杯与暖手礼袋企划",
    ip: undefined,
    start: "2026-12-18",
    end: "2026-12-31",
    product: "桂圆红枣烤奶、黑糖姜母轻乳",
    mechanic: "冬至当日购热饮享第二杯半价；购双杯热饮得朱砂红节日纸袋与暖贴",
    threshold: "¥32 双杯热饮",
    packaging: "朱砂红压纹暖手纸袋（红金烫印「暖冬」篆刻）、双层防烫波纹纸杯、镂空窗花杯套",
    merch: ["朱砂红烫金纸袋", "镂空窗花杯套", "围炉暖贴"],
    platforms: ["微信公众号", "小红书", "线下门店"],
    scope: "华东与华北门店主推",
    events: [
      { label: "冬至节气短片发布", kind: "预热", date: "2026-12-18", status: "recorded" },
      {
        label: "冬至小红杯与暖手礼袋上线",
        kind: "上线",
        date: "2026-12-21",
        end: "2026-12-31",
        status: "recorded",
      },
    ],
  },
  {
    id: "demo-case-06",
    brand: brands[5],
    type: "联名",
    title: "× 潮流玩具「云团熊」冬日毛绒季",
    ip: { name: "云团熊", kind: "潮玩IP" },
    start: "2026-11-22",
    end: "2026-12-18",
    product: "云朵芋泥波波、奶油栗子鲜奶",
    mechanic: "购¥45双杯套餐赠云团熊毛绒挂件（3款随机）+ 奶油色宽底无纺布保温袋",
    threshold: "¥45 盲抽套餐",
    packaging: "奶油米白覆膜无纺布保温袋（植绒熊耳立体造型）、立体熊耳杯盖、双层PP磨砂饮品杯",
    merch: ["云团熊毛绒挂件", "立体熊耳杯盖", "奶油白保温袋"],
    platforms: ["小红书", "抖音", "线下主题店"],
    scope: "全国门店",
    events: [
      { label: "潮玩联名开箱测评铺量", kind: "预热", date: "2026-11-20", status: "recorded" },
      {
        label: "云团熊冬日毛绒季上线",
        kind: "上线",
        date: "2026-11-22",
        end: "2026-12-18",
        status: "recorded",
      },
    ],
  },
  {
    id: "demo-case-07",
    brand: brands[0],
    type: "新品",
    title: "「泰式斑斓手打柠」区域限定返场",
    ip: undefined,
    start: "2026-11-10",
    end: "2026-11-24",
    product: "斑斓手打柠檬茶、椰香斑斓冰柠",
    mechanic: "经典人气款返场，小程序领 3 元立减券，购双杯得翠绿斑斓限定纸袋",
    threshold: "¥29 双杯返场",
    packaging: "翠绿莫兰迪牛皮纸双杯袋（极简大字排版）、透明PET高杯配绿色吸管包装",
    merch: ["翠绿极简纸袋", "透明高杯"],
    platforms: ["微信小程序", "小红书"],
    scope: "广东、广西、福建门店",
    events: [
      {
        label: "区域返场预告",
        kind: "上线",
        date: "2026-11-10",
        end: "2026-11-24",
        status: "recorded",
      },
    ],
  },
  {
    id: "demo-case-08",
    brand: brands[1],
    type: "渠道",
    title: "「山雾茶礼」企业年货与礼盒预售",
    ip: undefined,
    start: "2026-12-22",
    end: "2027-01-20",
    product: "冻干茶粉礼盒、乌龙茶包伴手礼",
    mechanic: "小程序与天猫旗舰店同步开启早鸟 88 折预售，定制丝带手提礼盒",
    threshold: "¥128 礼盒早鸟",
    packaging: "茶棕色肌理特种纸天地盖包装盒（烫金+击凸山峦纹）、丝带手提袋",
    merch: ["山雾天地盖茶礼盒", "定制丝带手提袋"],
    platforms: ["天猫", "微信小程序", "公众号"],
    scope: "线上全国发货",
    events: [
      {
        label: "年货茶礼早鸟预售开启",
        kind: "上线",
        date: "2026-12-22",
        end: "2027-01-20",
        status: "recorded",
      },
    ],
  },
];

for (const [idx, c] of campaigns.entries()) {
  if (await repo.get(c.id)) continue;
  const ev1 = {
    id: `ev-${c.id}-1`,
    caseId: c.id,
    kind: "text",
    text: `【脱敏演示公告】${c.brand.name}发布「${c.title}」，时间 ${c.start} 至 ${c.end}。主推产品：${c.product}。核心机制：${c.mechanic}。包材与物料：${c.packaging}。适用范围：${c.scope}。`,
    verbatim: [c.mechanic, c.packaging, c.scope],
    source: `${c.brand.name}官方公众号（演示）`,
    sourceLabel: "官方公众号",
    observedAt: c.start,
    uploadedAt: now,
    uploadedBy: OWNER,
    sha256: digest(`demo-ev-${c.id}-1`),
  };
  const ev2 = {
    id: `ev-${c.id}-2`,
    caseId: c.id,
    kind: "text",
    text: `【脱敏门店实拍记录】${c.brand.name}「${c.title}」门店物料已上架，${c.threshold}，消费者反馈对${c.merch[0]}关注度高。`,
    verbatim: [c.threshold, `对${c.merch[0]}关注度高`],
    source: "小红书实拍帖（演示）",
    sourceLabel: "小红书实拍",
    observedAt: c.start,
    uploadedAt: now,
    uploadedBy: OWNER,
    sha256: digest(`demo-ev-${c.id}-2`),
  };
  const ev3 = {
    id: `ev-${c.id}-3`,
    caseId: c.id,
    kind: "text",
    text: `【脱敏渠道监测】平台覆盖：${c.platforms.join("、")}。产品线：${c.product}。`,
    verbatim: [c.platforms.join("、"), c.product],
    source: "小程序与渠道观测（演示）",
    sourceLabel: "渠道监测",
    observedAt: c.start,
    uploadedAt: now,
    uploadedBy: OWNER,
    sha256: digest(`demo-ev-${c.id}-3`),
  };
  const facts = [
    ["周期", `${c.start} 至 ${c.end}`, ev1.id],
    ["产品", c.product, ev1.id],
    ["机制", c.mechanic, ev1.id],
    ["门槛", c.threshold, ev2.id],
    ["包材", c.packaging, ev1.id],
    ["周边", c.merch.join("、"), ev1.id],
    ["平台", c.platforms.join("、"), ev3.id],
    ["地区", c.scope, ev1.id],
  ].map(([key, value, evId], i) => ({
    id: `f-${c.id}-${i}`,
    caseId: c.id,
    key,
    value,
    evidenceIds: [evId],
    confidence: "high",
    confirmedBy: OWNER,
  }));

  const runId = `run-${c.id}`;
  const runs =
    idx < 5 || c.id === "demo-case-07"
      ? [
          {
            id: runId,
            createdAt: now,
            model: "演示推演（脱敏样本）",
            promptVersion: "demo-v2",
            input: facts,
            status: "success",
            inferences: [
              {
                id: `inf-${c.id}-0`,
                caseId: c.id,
                runId,
                question: "首要目标",
                answer: `双杯门槛（${c.threshold}）直接拉升客单价与双人结伴场景，同时借高辨识包材在小红书形成二次自然晒图传播。`,
                tier: 1,
                factIds: [facts[2].id, facts[3].id],
                quoteChecks: [
                  { factId: facts[2].id, quote: c.mechanic, matched: true },
                  { factId: facts[3].id, quote: c.threshold, matched: true },
                ],
                verdict: idx < 3 ? "证实" : undefined,
              },
              {
                id: `inf-${c.id}-1`,
                caseId: c.id,
                runId,
                question: "瞄准人群",
                answer: c.ip
                  ? `核心锁定「${c.ip.name}」垂类粉丝及一二线白领午后茶饮高频客群，用轻量周边降低周边收藏门槛。`
                  : "锁定冬日热饮与鲜果茶重度尝鲜客群，借季节限定色系制造情绪消费。",
                tier: 2,
                factIds: [facts[4].id],
                quoteChecks: [
                  { factId: facts[4].id, quote: c.packaging.slice(0, 14), matched: true },
                ],
              },
              {
                id: `inf-${c.id}-2`,
                caseId: c.id,
                runId,
                question: "下一步预判",
                answer: "若首周物料消化快，大概率在元旦或圣诞节点追加保温袋或异形杯套返场。",
                tier: 3,
                factIds: [facts[0].id],
                quoteChecks: [{ factId: facts[0].id, quote: c.start, matched: true }],
              },
            ],
          },
        ]
      : [];

  await repo.save(
    {
      id: c.id,
      brandId: c.brand.id,
      brandName: c.brand.name,
      category: c.brand.category,
      type: c.type,
      title: c.title,
      ip: c.ip,
      start: c.start,
      end: c.end,
      mechanic: c.mechanic,
      threshold: c.threshold,
      merch: c.merch,
      platforms: c.platforms,
      evidence: [ev1, ev2, ev3],
      facts,
      runs,
      dateBasis: "表格记载",
      signal: {
        reportPublished: false,
        reviewDueAt: runs.length
          ? new Date(Date.parse(c.end) + 30 * 86400000).toISOString().slice(0, 10)
          : undefined,
      },
      campaign: {
        category: c.type,
        context: c.packaging,
        tags: [],
        gaps: [],
        coverageThrough: "2026-12-23",
        events: c.events.map((e, ei) => ({
          id: `cev-${c.id}-${ei}`,
          label: e.label,
          kind: e.kind,
          date: e.date,
          end: e.end,
          status: e.status,
          basis: "text",
          note: "",
          evidenceIds: [ev1.id],
        })),
      },
      createdBy: OWNER,
      ownerId: OWNER,
      version: 0,
      createdAt: now,
      updatedAt: now,
    },
    0,
    `seed-${c.id}`,
  );
}

// ---------------------------------------------------------------------------
// 2. Merch & Packaging Demo Catalog + Crisp Illustrated WebP/JPG Artworks + Synthetic AI Index
// ---------------------------------------------------------------------------
const merchDemoDir = join(ROOT, "merch-demo");
const fullDir = join(ROOT, "merch-assets", "full");
const thumbDir = join(ROOT, "merch-assets", "thumb");
const aiDir = join(ROOT, "packaging-ai");
mkdirSync(merchDemoDir, { recursive: true });
mkdirSync(fullDir, { recursive: true });
mkdirSync(thumbDir, { recursive: true });
mkdirSync(aiDir, { recursive: true });

// 13-bin palette order matching upgraded color engine:
// [pink, red, orange, yellow, green, blue, purple, black, white, brown, cream, gold, morandi]
// For backward compatibility with 9-bin readers, first 9 match legacy bins!
const packagingSpecs = [
  {
    id: "pkg_ny_bag_01",
    caseId: "demo-case-01",
    archiveCaseId: "demo-case-01",
    brand: "柠野",
    title: "× 独立插画「冬日青柚社」联名双杯企划",
    name: "冬日青柚手绘宽底保温袋",
    form: "保温袋",
    kind: "主题包材",
    entity: "冬日青柚社",
    entityType: "艺术插画",
    year: 2026,
    month: 12,
    date: "2026-12-04",
    access: "¥39 双杯套餐赠",
    details:
      "覆铝膜宽底双杯保温袋，正面手绘青柚插画，局部烫金徽标，加厚手提织带，可装 2 杯 700ml 饮品。",
    style: "手绘插画",
    secondaryStyle: "清新花卉",
    visual: [91, 94, 88],
    shape: "bag",
    bg: "#F3F1E8",
    primary: "#2F6B4F",
    accent: "#D9A441",
    ink: "#1B2E24",
    width: 560,
    height: 640,
    palette9: [10, 8, 40, 140, 420, 20, 5, 35, 160],
    seedVec: [0.85, 0.2, 0.4, 0.9, 0.1, 0.3],
    group: false,
  },
  {
    id: "pkg_ny_cup_02",
    caseId: "demo-case-01",
    archiveCaseId: "demo-case-01",
    brand: "柠野",
    title: "× 独立插画「冬日青柚社」联名双杯企划",
    name: "700ml 青柚磨砂PP饮品杯",
    form: "饮品杯",
    kind: "主题包材",
    entity: "冬日青柚社",
    entityType: "艺术插画",
    year: 2026,
    month: 12,
    date: "2026-12-04",
    access: "单杯¥19 标配",
    details: "700ml 磨砂PP注塑杯身，半透明雾面质感，青柚线条丝印 + 定制鲜绿防漏扣杯盖。",
    style: "清新花卉",
    secondaryStyle: "极简留白",
    visual: [88, 84, 90],
    shape: "cup",
    bg: "#F6F5EF",
    primary: "#4C8C5A",
    accent: "#E5C158",
    ink: "#1E3023",
    width: 480,
    height: 700,
    palette9: [5, 5, 25, 180, 460, 15, 0, 20, 210],
    seedVec: [0.82, 0.25, 0.35, 0.85, 0.15, 0.2],
    group: false,
  },
  {
    id: "pkg_ny_sleeve_03",
    caseId: "demo-case-01",
    archiveCaseId: "demo-case-01",
    brand: "柠野",
    title: "× 独立插画「冬日青柚社」联名双杯企划",
    name: "柚叶异形模切瓦楞杯套",
    form: "杯套",
    kind: "主题包材",
    entity: "冬日青柚社",
    entityType: "艺术插画",
    year: 2026,
    month: 12,
    date: "2026-12-04",
    access: "热饮单杯标配",
    details: "350g 白卡覆哑膜 + 模切异形柚叶边缘轮廓 + 压纹防滑，适配中杯与大杯热饮。",
    style: "手绘插画",
    secondaryStyle: "极简留白",
    visual: [84, 87, 86],
    shape: "sleeve",
    bg: "#F5F3EC",
    primary: "#D9A441",
    accent: "#2F6B4F",
    ink: "#2B261C",
    width: 580,
    height: 440,
    palette9: [10, 12, 160, 390, 210, 10, 0, 25, 140],
    seedVec: [0.78, 0.18, 0.45, 0.88, 0.1, 0.25],
    group: false,
  },
  {
    id: "pkg_sw_bag_04",
    caseId: "demo-case-02",
    archiveCaseId: "demo-case-02",
    brand: "山雾茶社",
    title: "× 博物馆「宋韵青瓷」非遗冬茶季",
    name: "宋韵天青冰裂纹特种纸袋",
    form: "纸袋",
    kind: "主题包材",
    entity: "宋韵青瓷特展",
    entityType: "文旅文博",
    year: 2026,
    month: 12,
    date: "2026-12-08",
    access: "¥42 双杯礼遇赠",
    details: "250g 天青色肌理特种艺术纸，正面击凸冰裂纹 + 哑金烫印馆藏铭文，宽缎带扁提手。",
    style: "国风水墨",
    secondaryStyle: "极简留白",
    visual: [95, 96, 94],
    shape: "bag",
    bg: "#F2F4F2",
    primary: "#6E9A94",
    accent: "#B89348",
    ink: "#1E3030",
    width: 540,
    height: 660,
    palette9: [0, 0, 15, 70, 320, 280, 10, 20, 190],
    seedVec: [0.15, 0.94, 0.82, 0.25, 0.72, 0.1],
    group: false,
  },
  {
    id: "pkg_sw_cup_05",
    caseId: "demo-case-02",
    archiveCaseId: "demo-case-02",
    brand: "山雾茶社",
    title: "× 博物馆「宋韵青瓷」非遗冬茶季",
    name: "天青双层中空隔热纸杯",
    form: "饮品杯",
    kind: "主题包材",
    entity: "宋韵青瓷特展",
    entityType: "文旅文博",
    year: 2026,
    month: 12,
    date: "2026-12-08",
    access: "单杯¥22 标配",
    details: "双层中空隔热纸杯，杯身模拟宋代青瓷开片釉色渐变，局部逆向磨砂工艺。",
    style: "国风水墨",
    secondaryStyle: "渐变色彩",
    visual: [92, 91, 93],
    shape: "cup",
    bg: "#F1F3F2",
    primary: "#7CA59E",
    accent: "#C5A55A",
    ink: "#1F3331",
    width: 480,
    height: 700,
    palette9: [0, 0, 10, 60, 350, 290, 5, 18, 210],
    seedVec: [0.18, 0.91, 0.8, 0.22, 0.75, 0.12],
    group: false,
  },
  {
    id: "pkg_qg_cup_06",
    caseId: "demo-case-03",
    archiveCaseId: "demo-case-03",
    brand: "青果集",
    title: "「红颜草莓瀑布」冬日限定鲜果季",
    name: "红颜草莓白描高透PET大杯",
    form: "饮品杯",
    kind: "主题包材",
    entity: "冬日鲜果季",
    entityType: "季节限定",
    year: 2026,
    month: 12,
    date: "2026-12-10",
    access: "单杯¥20 标配",
    details: "650ml 高透PET晶莹杯，单色丝印白描草莓线条，配合粉红草莓贴纸形成高颜值挂壁效果。",
    style: "清新花卉",
    secondaryStyle: "可爱卡通",
    visual: [86, 82, 89],
    shape: "cup",
    bg: "#FBF3F5",
    primary: "#E57A93",
    accent: "#B83351",
    ink: "#3B1B24",
    width: 480,
    height: 700,
    palette9: [490, 180, 15, 10, 35, 5, 15, 10, 210],
    seedVec: [0.4, 0.15, 0.2, 0.92, 0.8, 0.65],
    group: false,
  },
  {
    id: "pkg_qg_bag_07",
    caseId: "demo-case-03",
    archiveCaseId: "demo-case-03",
    brand: "青果集",
    title: "「红颜草莓瀑布」冬日限定鲜果季",
    name: "草莓粉磨砂手提袋 + 局部UV杯贴",
    form: "手提袋",
    kind: "主题包材",
    entity: "冬日鲜果季",
    entityType: "季节限定",
    year: 2026,
    month: 12,
    date: "2026-12-10",
    access: "双杯鲜果茶随单配",
    details: "低饱和草莓粉哑面覆膜白卡袋，正面满版草莓局部UV亮油，搭配同系圆形杯贴。",
    style: "可爱卡通",
    secondaryStyle: "清新花卉",
    visual: [85, 83, 87],
    shape: "bag",
    bg: "#FBF4F6",
    primary: "#F09FB3",
    accent: "#C83B5E",
    ink: "#441E29",
    width: 540,
    height: 640,
    palette9: [560, 150, 10, 5, 25, 0, 20, 12, 180],
    seedVec: [0.42, 0.14, 0.22, 0.9, 0.84, 0.6],
    group: true,
  },
  {
    id: "pkg_zj_box_08",
    caseId: "demo-case-04",
    archiveCaseId: "demo-case-04",
    brand: "昼间咖啡",
    title: "× 动画《星轨巡游》圣诞跨年联动",
    name: "星轨巡游镭射星空联名礼盒",
    form: "包装盒",
    kind: "主题包材",
    entity: "星轨巡游",
    entityType: "动漫二次元",
    year: 2026,
    month: 12,
    date: "2026-12-15",
    access: "¥58 限定礼盒含保温杯",
    details: "硬质灰板裱镭射银卡，深海蓝专色印刷 + 烫银星轨线稿，磁吸翻盖结构。",
    style: "动漫角色",
    secondaryStyle: "潮流涂鸦",
    visual: [93, 95, 85],
    shape: "box",
    bg: "#ECEFF5",
    primary: "#1B3358",
    accent: "#7CC6FE",
    ink: "#0F1D33",
    width: 640,
    height: 480,
    palette9: [5, 10, 15, 45, 20, 520, 140, 150, 65],
    seedVec: [0.1, 0.2, 0.95, 0.15, 0.3, 0.92],
    group: false,
  },
  {
    id: "pkg_zj_bag_09",
    caseId: "demo-case-04",
    archiveCaseId: "demo-case-04",
    brand: "昼间咖啡",
    title: "× 动画《星轨巡游》圣诞跨年联动",
    name: "复古牛皮纸网点印刷双杯袋",
    form: "纸袋",
    kind: "主题包材",
    entity: "星轨巡游",
    entityType: "动漫二次元",
    year: 2026,
    month: 12,
    date: "2026-12-15",
    access: "¥36 联名双杯随单赠",
    details: "180g 本色未漂白牛皮纸，单黑复古网点漫画印刷，纸绳扭股提手，强环保复古感。",
    style: "复古印刷",
    secondaryStyle: "黑白线条",
    visual: [89, 90, 91],
    shape: "bag",
    bg: "#F4F0E8",
    primary: "#A67C52",
    accent: "#1F242B",
    ink: "#231E18",
    width: 540,
    height: 640,
    palette9: [5, 15, 280, 120, 10, 10, 5, 190, 110],
    seedVec: [0.22, 0.45, 0.88, 0.3, 0.15, 0.85],
    group: false,
  },
  {
    id: "pkg_cx_bag_10",
    caseId: "demo-case-05",
    archiveCaseId: "demo-case-05",
    brand: "茶叙东方",
    title: "冬至「围炉暖茶」小红杯与暖手礼袋企划",
    name: "朱砂红篆刻压纹暖手纸袋",
    form: "纸袋",
    kind: "主题包材",
    entity: "冬至围炉季",
    entityType: "节气节日",
    year: 2026,
    month: 12,
    date: "2026-12-21",
    access: "¥32 双杯热饮配赠",
    details: "230g 满版专色朱砂红特种纸，正面红金烫印篆刻「暖冬」印章与击凸宣纸肌理。",
    style: "节日喜庆",
    secondaryStyle: "国风水墨",
    visual: [94, 92, 93],
    shape: "bag",
    bg: "#F8F3EF",
    primary: "#B52B27",
    accent: "#D9A84E",
    ink: "#3D1211",
    width: 540,
    height: 650,
    palette9: [30, 580, 90, 85, 5, 0, 5, 30, 120],
    seedVec: [0.3, 0.78, 0.25, 0.4, 0.92, 0.2],
    group: false,
  },
  {
    id: "pkg_cx_sleeve_11",
    caseId: "demo-case-05",
    archiveCaseId: "demo-case-05",
    brand: "茶叙东方",
    title: "冬至「围炉暖茶」小红杯与暖手礼袋企划",
    name: "镂空窗花模切防烫杯套",
    form: "杯套",
    kind: "主题包材",
    entity: "冬至围炉季",
    entityType: "节气节日",
    year: 2026,
    month: 12,
    date: "2026-12-21",
    access: "热饮单杯标配",
    details: "双层红金卡纸精准模切中式窗花镂空，透出内层米白杯身茶诗文案。",
    style: "节日喜庆",
    secondaryStyle: "国风水墨",
    visual: [90, 93, 91],
    shape: "sleeve",
    bg: "#F7F2EC",
    primary: "#A62622",
    accent: "#E3B866",
    ink: "#35100F",
    width: 580,
    height: 430,
    palette9: [25, 520, 110, 100, 0, 0, 5, 25, 160],
    seedVec: [0.28, 0.82, 0.22, 0.35, 0.9, 0.18],
    group: false,
  },
  {
    id: "pkg_yd_bag_12",
    caseId: "demo-case-06",
    archiveCaseId: "demo-case-06",
    brand: "云朵果茶",
    title: "× 潮流玩具「云团熊」冬日毛绒季",
    name: "奶油米白立体熊耳保温袋",
    form: "保温袋",
    kind: "主题包材",
    entity: "云团熊",
    entityType: "潮玩IP",
    year: 2026,
    month: 11,
    date: "2026-11-22",
    access: "¥45 盲抽套餐标配",
    details:
      "奶油米白覆膜无纺布 + 顶部缝制立体植绒熊耳，内层加厚保温铝膜，拉链封口可二次作午餐袋。",
    style: "可爱卡通",
    secondaryStyle: "极简留白",
    visual: [92, 95, 90],
    shape: "bag",
    bg: "#F4F0E9",
    primary: "#E6DAC6",
    accent: "#8C6239",
    ink: "#3B2B1E",
    width: 560,
    height: 640,
    palette9: [15, 10, 120, 140, 10, 5, 5, 35, 380],
    seedVec: [0.65, 0.3, 0.15, 0.82, 0.5, 0.72],
    group: false,
  },
  {
    id: "pkg_yd_lid_13",
    caseId: "demo-case-06",
    archiveCaseId: "demo-case-06",
    brand: "云朵果茶",
    title: "× 潮流玩具「云团熊」冬日毛绒季",
    name: "立体熊耳注塑杯盖 + 磨砂杯全家福",
    form: "杯盖",
    kind: "主题包材",
    entity: "云团熊",
    entityType: "潮玩IP",
    year: 2026,
    month: 11,
    date: "2026-11-22",
    access: "联名大杯标配",
    details: "开模定制奶油色立体熊耳注塑杯盖，配双层磨砂杯身，强打卡属性。",
    style: "可爱卡通",
    secondaryStyle: "渐变色彩",
    visual: [81, 89, 82],
    shape: "cup",
    bg: "#F5F1EB",
    primary: "#D9C3A3",
    accent: "#6E4B32",
    ink: "#2E2016",
    width: 500,
    height: 680,
    palette9: [20, 10, 140, 160, 10, 5, 5, 40, 340],
    seedVec: [0.68, 0.28, 0.18, 0.8, 0.48, 0.7],
    group: true,
  },
  {
    id: "pkg_ny_bag_14",
    caseId: "demo-case-07",
    archiveCaseId: "demo-case-07",
    brand: "柠野",
    title: "「泰式斑斓手打柠」区域限定返场",
    name: "翠绿莫兰迪大字极简双杯袋",
    form: "纸袋",
    kind: "主题包材",
    entity: "区域返场企划",
    entityType: "经典返场",
    year: 2026,
    month: 11,
    date: "2026-11-10",
    access: "¥29 返场双杯随单",
    details: "160g 环保再生牛皮纸满版印莫兰迪斑斓绿，瑞士网格大字排版，无多余插画装饰。",
    style: "极简留白",
    secondaryStyle: "黑白线条",
    visual: [90, 86, 95],
    shape: "bag",
    bg: "#F1F3EE",
    primary: "#4A7C59",
    accent: "#1C2E22",
    ink: "#16261C",
    width: 540,
    height: 650,
    palette9: [0, 0, 15, 55, 560, 40, 0, 50, 220],
    seedVec: [0.92, 0.35, 0.25, 0.55, 0.18, 0.15],
    group: false,
  },
  {
    id: "pkg_sw_box_15",
    caseId: "demo-case-08",
    archiveCaseId: "demo-case-08",
    brand: "山雾茶社",
    title: "「山雾茶礼」企业年货与礼盒预售",
    name: "茶棕肌理特种纸山峦天地盖礼盒",
    form: "包装盒",
    kind: "主题包材",
    entity: "企业茶礼",
    entityType: "渠道礼盒",
    year: 2026,
    month: 12,
    date: "2026-12-22",
    access: "¥128 线上早鸟礼盒",
    details: "茶棕色棉感肌理特种纸裱灰板，多层浮雕击凸山峦轮廓 + 细线烫金，配哑光缎带提手。",
    style: "极简留白",
    secondaryStyle: "自然风景",
    visual: [94, 91, 96],
    shape: "box",
    bg: "#F3EFE9",
    primary: "#6E523D",
    accent: "#C8A464",
    ink: "#2A1E15",
    width: 640,
    height: 480,
    palette9: [0, 15, 290, 95, 10, 5, 0, 140, 150],
    seedVec: [0.2, 0.88, 0.65, 0.2, 0.45, 0.25],
    group: false,
  },
  {
    id: "pkg_qg_sticker_16",
    caseId: "demo-case-03",
    archiveCaseId: "demo-case-03",
    brand: "青果集",
    title: "「红颜草莓瀑布」冬日限定鲜果季",
    name: "草莓异形亮面模切杯贴组",
    form: "杯贴",
    kind: "主题包材",
    entity: "冬日鲜果季",
    entityType: "季节限定",
    year: 2026,
    month: 12,
    date: "2026-12-10",
    access: "果茶单杯随机贴附",
    details: "防水透明PVC底材 + 局部UV光油亮面印刷，抗冷饮冷凝水不翘边。",
    style: "可爱卡通",
    secondaryStyle: "潮流涂鸦",
    visual: [82, 80, 84],
    shape: "sleeve",
    bg: "#FCF5F7",
    primary: "#D64568",
    accent: "#F5B8C6",
    ink: "#3B1520",
    width: 560,
    height: 440,
    palette9: [420, 260, 20, 15, 40, 0, 15, 15, 180],
    seedVec: [0.45, 0.12, 0.24, 0.88, 0.78, 0.58],
    group: false,
  },
];

function buildPackagingSvg(s) {
  const { width: w, height: h, bg, primary, accent, ink, shape, brand, name, style } = s;
  let artwork = "";
  if (shape === "cup") {
    artwork = `
      <ellipse cx="${w / 2}" cy="${h * 0.82}" rx="${w * 0.24}" ry="16" fill="${ink}" opacity="0.1"/>
      <path d="M${w * 0.28} ${h * 0.25} L${w * 0.72} ${h * 0.25} L${w * 0.65} ${h * 0.8} L${w * 0.35} ${h * 0.8} Z" fill="${primary}" stroke="${ink}" stroke-width="2.5"/>
      <rect x="${w * 0.24}" y="${h * 0.19}" width="${w * 0.52}" height="${h * 0.06}" rx="8" fill="#FFFFFF" stroke="${ink}" stroke-width="2.5"/>
      <path d="M${w * 0.33} ${h * 0.19} Q${w / 2} ${h * 0.08} ${w * 0.67} ${h * 0.19}" fill="none" stroke="${ink}" stroke-width="2.5"/>
      <rect x="${w * 0.53}" y="${h * 0.06}" width="14" height="${h * 0.14}" rx="4" fill="${accent}" stroke="${ink}" stroke-width="2"/>
      <rect x="${w * 0.31}" y="${h * 0.43}" width="${w * 0.38}" height="${h * 0.2}" rx="6" fill="#FAF8F3" opacity="0.94" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="${w / 2}" cy="${h * 0.51}" r="22" fill="${accent}" opacity="0.9"/>
      <line x1="${w * 0.37}" y1="${h * 0.58}" x2="${w * 0.63}" y2="${h * 0.58}" stroke="${ink}" stroke-width="2" opacity="0.45"/>
    `;
  } else if (shape === "bag") {
    artwork = `
      <ellipse cx="${w / 2}" cy="${h * 0.85}" rx="${w * 0.3}" ry="16" fill="${ink}" opacity="0.1"/>
      <path d="M${w * 0.38} ${h * 0.26} C${w * 0.38} ${h * 0.11}, ${w * 0.62} ${h * 0.11}, ${w * 0.62} ${h * 0.26}" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>
      <rect x="${w * 0.2}" y="${h * 0.25}" width="${w * 0.6}" height="${h * 0.58}" rx="6" fill="${primary}" stroke="${ink}" stroke-width="2.5"/>
      <line x1="${w * 0.2}" y1="${h * 0.32}" x2="${w * 0.8}" y2="${h * 0.32}" stroke="${ink}" stroke-width="1.2" opacity="0.25"/>
      <rect x="${w * 0.29}" y="${h * 0.39}" width="${w * 0.42}" height="${h * 0.31}" rx="4" fill="#FAF8F3" opacity="0.92" stroke="${ink}" stroke-width="1.5"/>
      <circle cx="${w / 2}" cy="${h * 0.51}" r="34" fill="${accent}"/>
      <rect x="${w * 0.37}" y="${h * 0.62}" width="${w * 0.26}" height="8" rx="3" fill="${ink}" opacity="0.35"/>
    `;
  } else if (shape === "box") {
    artwork = `
      <ellipse cx="${w / 2}" cy="${h * 0.8}" rx="${w * 0.34}" ry="18" fill="${ink}" opacity="0.12"/>
      <rect x="${w * 0.16}" y="${h * 0.26}" width="${w * 0.68}" height="${h * 0.5}" rx="6" fill="${primary}" stroke="${ink}" stroke-width="2.5"/>
      <rect x="${w * 0.14}" y="${h * 0.22}" width="${w * 0.72}" height="${h * 0.14}" rx="5" fill="${primary}" stroke="${ink}" stroke-width="2.5"/>
      <rect x="${w * 0.46}" y="${h * 0.22}" width="${w * 0.08}" height="${h * 0.54}" fill="${accent}" opacity="0.92"/>
      <circle cx="${w / 2}" cy="${h * 0.51}" r="30" fill="#FAF8F3" stroke="${ink}" stroke-width="2"/>
      <circle cx="${w / 2}" cy="${h * 0.51}" r="14" fill="${accent}"/>
    `;
  } else {
    // sleeve / sticker
    artwork = `
      <ellipse cx="${w / 2}" cy="${h * 0.78}" rx="${w * 0.3}" ry="14" fill="${ink}" opacity="0.1"/>
      <path d="M${w * 0.18} ${h * 0.28} L${w * 0.82} ${h * 0.28} L${w * 0.74} ${h * 0.72} L${w * 0.26} ${h * 0.72} Z" fill="${primary}" stroke="${ink}" stroke-width="2.5"/>
      <circle cx="${w * 0.36}" cy="${h * 0.5}" r="28" fill="${accent}"/>
      <rect x="${w * 0.48}" y="${h * 0.41}" width="${w * 0.22}" height="12" rx="4" fill="#FAF8F3" opacity="0.9"/>
      <rect x="${w * 0.48}" y="${h * 0.54}" width="${w * 0.15}" height="8" rx="3" fill="#FAF8F3" opacity="0.6"/>
    `;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="${bg}"/>
    <rect x="16" y="16" width="${w - 32}" height="${h - 32}" fill="none" stroke="${ink}" stroke-opacity="0.12" stroke-width="1"/>
    ${artwork}
    <text x="32" y="46" font-family="PingFang SC, Noto Sans SC, sans-serif" font-size="14" font-weight="600" fill="${ink}" opacity="0.78">${brand} · ${s.form}</text>
    <text x="${w - 32}" y="46" text-anchor="end" font-family="SFMono-Regular, monospace" font-size="12" fill="${ink}" opacity="0.5">${s.date}</text>
    <text x="32" y="${h - 28}" font-family="PingFang SC, Noto Sans SC, sans-serif" font-size="13" fill="${ink}" opacity="0.65">${name.slice(0, 18)}</text>
    <text x="${w - 32}" y="${h - 28}" text-anchor="end" font-family="PingFang SC, Noto Sans SC, sans-serif" font-size="12" fill="${ink}" opacity="0.5">${style}</text>
  </svg>`;
}

const catalogRows = [];
const photoRows = [];
const indexEntries = {};

for (const s of packagingSpecs) {
  const svgBuf = Buffer.from(buildPackagingSvg(s));
  await sharp(svgBuf)
    .webp({ quality: 88 })
    .toFile(join(fullDir, `${s.id}.webp`));
  await sharp(svgBuf)
    .resize({ width: 420 })
    .jpeg({ quality: 84 })
    .toFile(join(thumbDir, `${s.id}.jpg`));

  catalogRows.push({
    rowId: `row-${s.id}`,
    caseId: s.caseId,
    archiveCaseId: s.archiveCaseId,
    name: s.name,
    form: s.form,
    kind: s.kind,
    brand: s.brand,
    title: s.title,
    entity: s.entity,
    entityType: s.entityType,
    year: s.year,
    month: s.month,
    date: s.date,
    access: s.access,
    channel: "全国门店 / 小程序",
    notes: s.details,
    evidenceText: s.details,
    evidenceUrls: [`https://example.invalid/demo/${s.caseId}`],
  });

  photoRows.push({
    id: s.id,
    caseId: s.caseId,
    archiveCaseId: s.archiveCaseId,
    itemNames: s.group ? [s.name, `${s.brand}同系列配饰`] : [s.name],
    caption: s.name,
    credit: `${s.brand}演示参考图`,
    brand: s.brand,
    title: s.title,
    page: `https://example.invalid/demo/${s.caseId}`,
    url: `https://example.invalid/demo/${s.id}.webp`,
  });

  // Deterministic unit-normalized 512-dim vector derived from seedVec so cosine similarity clusters genuinely similar designs!
  const raw = new Float64Array(512);
  for (let i = 0; i < 512; i++) {
    const base = s.seedVec[i % s.seedVec.length];
    const wave = Math.sin((i + 1) * 0.37 + base * 7.1) * 0.25 + base;
    raw[i] = wave;
  }
  let norm = 0;
  for (let i = 0; i < 512; i++) norm += raw[i] * raw[i];
  norm = Math.sqrt(norm) || 1;
  const vector = Array.from(raw, (v) => Math.round((v / norm) * 10000));

  indexEntries[s.id] = {
    palette: s.palette9,
    vector,
    visual: s.visual,
    style: s.style,
    secondaryStyle: s.secondaryStyle,
  };
}

// Also add 4 companion non-packaging merch rows so /merch room feels full
const companionMerch = [
  {
    id: "m1",
    caseId: "demo-case-01",
    brand: "柠野",
    title: campaigns[0].title,
    name: "植绒青柚徽章",
    form: "徽章",
    kind: "收藏周边",
    entity: "冬日青柚社",
    entityType: "艺术插画",
    date: "2026-12-04",
    access: "¥39 双杯赠",
  },
  {
    id: "m2",
    caseId: "demo-case-02",
    brand: "山雾茶社",
    title: campaigns[1].title,
    name: "青瓷金属书签",
    form: "书签",
    kind: "收藏周边",
    entity: "宋韵青瓷特展",
    entityType: "文旅文博",
    date: "2026-12-08",
    access: "¥42 双杯赠",
  },
  {
    id: "m3",
    caseId: "demo-case-04",
    brand: "昼间咖啡",
    title: campaigns[3].title,
    name: "镭射角色徽章盲抽",
    form: "徽章",
    kind: "收藏周边",
    entity: "星轨巡游",
    entityType: "动漫二次元",
    date: "2026-12-15",
    access: "¥36 盲抽",
  },
  {
    id: "m4",
    caseId: "demo-case-06",
    brand: "云朵果茶",
    title: campaigns[5].title,
    name: "云团熊毛绒挂件",
    form: "毛绒挂件",
    kind: "收藏周边",
    entity: "云团熊",
    entityType: "潮玩IP",
    date: "2026-11-22",
    access: "¥45 盲抽",
  },
];
for (const m of companionMerch) {
  catalogRows.push({
    rowId: `row-${m.id}`,
    caseId: m.caseId,
    archiveCaseId: m.caseId,
    name: m.name,
    form: m.form,
    kind: m.kind,
    brand: m.brand,
    title: m.title,
    entity: m.entity,
    entityType: m.entityType,
    year: 2026,
    month: Number(m.date.slice(5, 7)),
    date: m.date,
    access: m.access,
    channel: "全国门店",
    notes: `${m.brand} ${m.name}（脱敏演示数据）`,
    evidenceText: `${m.access}，随活动限量发放。`,
    evidenceUrls: [`https://example.invalid/demo/${m.caseId}`],
  });
}

const kindCounts = {};
for (const r of catalogRows) kindCounts[r.kind] = (kindCounts[r.kind] || 0) + 1;
const catalogJson = {
  rows: catalogRows,
  checkedThrough: "2026-12-23",
  stats: {
    brands: new Set(catalogRows.map((r) => r.brand)).size,
    coveredCases: new Set(catalogRows.map((r) => r.caseId)).size,
    rows: catalogRows.length,
    forms: new Set(catalogRows.map((r) => r.form)).size,
    kindCounts,
  },
  kinds: Object.keys(kindCounts),
  roles: ["品牌方", "IP合作方"],
  sources: {},
};

writeFileSync(join(merchDemoDir, "catalog.json"), JSON.stringify(catalogJson, null, 2));
writeFileSync(join(merchDemoDir, "photos.json"), JSON.stringify(photoRows, null, 2));

const fingerprint = indexFingerprint(catalogJson.rows, photoRows);
writeFileSync(
  join(aiDir, "index.json"),
  JSON.stringify({
    model: indexSchema,
    fingerprint,
    entries: indexEntries,
  }),
);

// ---------------------------------------------------------------------------
// 3. Seed XHS Brand Board SQLite (.archive-preview/xhs.db)
// ---------------------------------------------------------------------------
const xhsPath = join(ROOT, "xhs.db");
rmSync(xhsPath, { force: true });
const xhs = new XhsStore(xhsPath, 120);
try {
  const runId = xhs.startRun("scheduled", "2026-12-23T02:00:00.000Z");
  const xhsNotes = [
    {
      id: "xhs001",
      account: "linlee",
      brand: "柠野",
      title: "青柚保温袋终于补货！这波烫金细节太能打了",
      body: "全国320城双杯套餐今日加推补货，宽底保温袋实测装两杯大杯不晃。",
      tags: ["冬日青柚社", "联名周边", "保温袋"],
      at: "2026-12-22T06:00:00.000Z",
      likes: 4820,
      collects: 1940,
      comments: 412,
      ratio: 3.1,
    },
    {
      id: "xhs002",
      account: "chagee",
      brand: "山雾茶社",
      title: "把宋代青瓷装进一杯冬茶｜非遗冰裂纹纸袋开箱",
      body: "特种艺术纸压纹+哑金铭文，喝完都舍不得扔的茶饮手提袋。",
      tags: ["宋韵青瓷", "国风包装", "上新"],
      at: "2026-12-22T03:00:00.000Z",
      likes: 6250,
      collects: 3120,
      comments: 530,
      ratio: 2.8,
    },
    {
      id: "xhs003",
      account: "heytea",
      brand: "青果集",
      title: "满杯红颜草莓瀑布回归，粉嫩毛绒杯套怎么领？",
      body: "首周买一赠一，购两杯草莓鲜果茶直接解锁草莓毛绒杯套。",
      tags: ["草莓新品", "毛绒杯套", "买一赠一"],
      at: "2026-12-21T08:00:00.000Z",
      likes: 3890,
      collects: 1520,
      comments: 318,
      ratio: 2.2,
    },
    {
      id: "xhs004",
      account: "luckin",
      brand: "昼间咖啡",
      title: "星轨巡游圣诞盲抽第二弹预告！镭射礼盒限量开抢",
      body: "12月25日加推限定星空保温袋，牛皮纸袋同步返场。",
      tags: ["星轨巡游", "圣诞联动", "盲抽"],
      at: "2026-12-22T10:00:00.000Z",
      likes: 5410,
      collects: 2410,
      comments: 690,
      ratio: 2.6,
    },
    {
      id: "xhs005",
      account: "chaxu",
      brand: "茶叙东方",
      title: "冬至围炉暖茶｜朱砂红镂空窗花杯套太有年味了",
      body: "热饮第二杯半价，桂圆红枣烤奶配镂空窗花杯套。",
      tags: ["冬至", "节气热饮", "小红杯"],
      at: "2026-12-21T02:00:00.000Z",
      likes: 2140,
      collects: 890,
      comments: 165,
      ratio: 1.7,
    },
    {
      id: "xhs006",
      account: "linlee",
      brand: "柠野",
      title: "斑斓手打柠评论区呼声最高的返场安排上了吗？",
      body: "华南门店限定返场口碑炸裂，评论区留言你最想全国返场的城市。",
      tags: ["求返场", "手打柠檬茶", "互动"],
      at: "2026-12-20T09:00:00.000Z",
      likes: 1680,
      collects: 540,
      comments: 284,
      ratio: 1.4,
    },
    {
      id: "xhs007",
      account: "heytea",
      brand: "青果集",
      title: "周末门店排队实况提醒：小程序提前下单免等",
      body: "部分热门商圈门店草莓新品排队较长，建议提前20分钟小程序点单。",
      tags: ["门店排队", "下单攻略"],
      at: "2026-12-19T07:00:00.000Z",
      likes: 920,
      collects: 310,
      comments: 196,
      ratio: 0.9,
    },
    {
      id: "xhs008",
      account: "chagee",
      brand: "山雾茶社",
      title: "山雾茶礼天地盖礼盒早鸟开启，茶棕浮雕质感拉满",
      body: "企业年货与伴手礼优选，冻干茶粉+乌龙茶包双拼。",
      tags: ["茶礼盒", "年货预售"],
      at: "2026-12-19T04:00:00.000Z",
      likes: 1850,
      collects: 940,
      comments: 112,
      ratio: 1.3,
    },
  ];
  for (const n of xhsNotes) {
    xhs.saveNote({
      noteId: n.id,
      account: n.account,
      brand: n.brand,
      url: `https://www.xiaohongshu.com/explore/${n.id}`,
      title: n.title,
      body: n.body,
      tags: n.tags,
      images: [],
      publishedRaw: n.at.slice(0, 10),
      publishedAt: n.at,
      precision: "day",
      likes: n.likes,
      collects: n.collects,
      comments: n.comments,
      firstSeenAt: n.at,
      pushedAt: n.at,
      pushStatus: "ok",
    });
    xhs.db
      .prepare("INSERT OR IGNORE INTO note_snapshots VALUES(?,?,?,?,?,?)")
      .run(
        n.id,
        24,
        n.at,
        Math.round(n.likes * 0.72),
        Math.round(n.collects * 0.7),
        Math.round(n.comments * 0.75),
      );
    xhs.db
      .prepare("INSERT OR IGNORE INTO note_like_samples VALUES(?,?,?,?,?)")
      .run(
        n.id,
        n.brand,
        "2026-12-21T10:00:00.000Z",
        String(Math.round(n.likes * 0.65)),
        n.account,
      );
    xhs.db
      .prepare("INSERT OR IGNORE INTO note_like_samples VALUES(?,?,?,?,?)")
      .run(n.id, n.brand, "2026-12-22T10:00:00.000Z", String(n.likes), n.account);
  }

  // Follower samples across 10 days for 4 brands
  const profiles = [
    ["a00000000000000000000001", "linlee", "柠野", 48.2],
    ["a00000000000000000000002", "chagee", "山雾茶社", 112.4],
    ["a00000000000000000000003", "heytea", "青果集", 168.0],
    ["a00000000000000000000004", "luckin", "昼间咖啡", 245.5],
  ];
  for (let d = 13; d <= 22; d++) {
    const day = `2026-12-${String(d).padStart(2, "0")}T02:00:00.000Z`;
    for (const [pid, acc, brand, base] of profiles) {
      const val = (base + (d - 13) * 0.35 + (d > 19 ? 0.5 : 0)).toFixed(1);
      xhs.recordFollowers(pid, acc, brand, day, `${val}万`);
    }
  }

  // Comment categories & sentiments
  const commentRows = [
    ["xhs001", "2026-12-22T09:00:00.000Z", "晒周边", "正", 18],
    ["xhs001", "2026-12-22T09:00:00.000Z", "问门店", "中", 12],
    ["xhs001", "2026-12-22T09:00:00.000Z", "求返场", "正", 9],
    ["xhs002", "2026-12-22T09:00:00.000Z", "晒周边", "正", 24],
    ["xhs002", "2026-12-22T09:00:00.000Z", "夸口味", "正", 15],
    ["xhs003", "2026-12-21T11:00:00.000Z", "吐槽排队", "负", 14],
    ["xhs003", "2026-12-21T11:00:00.000Z", "问价格", "中", 11],
    ["xhs004", "2026-12-22T11:00:00.000Z", "晒周边", "正", 22],
    ["xhs004", "2026-12-22T11:00:00.000Z", "吐槽排队", "负", 16],
    ["xhs006", "2026-12-20T12:00:00.000Z", "求返场", "正", 27],
  ];
  for (const [nid, at, cat, sent, cnt] of commentRows) {
    xhs.db
      .prepare(
        "INSERT OR IGNORE INTO note_comments(note_id, at, category, sentiment, count) VALUES(?,?,?,?,?)",
      )
      .run(nid, at, cat, sent, cnt);
  }
  xhs.addDetailOpen("2026-12-23");
  xhs.finishRun(runId, {
    finishedAt: "2026-12-23T02:18:00.000Z",
    accountsOk: 6,
    accountsFailed: 0,
    newNotes: 4,
    pushed: 4,
    error: null,
  });
} finally {
  xhs.close();
}

// ---------------------------------------------------------------------------
// 4. Seed Collection Inbox Items
// ---------------------------------------------------------------------------
const col = new CollectionStore(store, OWNER);
const sampleInbox = [
  {
    url: "https://example.invalid/news/demo-review-1",
    title: "山雾茶社「宋韵青瓷」二期加推暖手杯套（待人工复核）",
    body: "据悉山雾茶社拟于元旦前后在华东门店追加宋韵青瓷二期杯套与烫金红包袋，具体门槛待官方公布。",
    images: [],
    brand: "demo-sw",
    sourceId: "xhs-demo-sw",
    sourceName: "小红书 · 山雾茶社",
    publishedAt: "2026-12-22",
    capturedAt: now,
    fullText: true,
  },
  {
    url: "https://example.invalid/news/demo-queued-2",
    title: "青果集官宣 2027 元旦「金桔暴打」新品预告",
    body: "青果集预告元旦档期上线金桔系列鲜果茶，同步推出鎏金贺岁纸袋。",
    images: [],
    brand: "demo-qg",
    sourceId: "rss-demo",
    sourceName: "茶饮资讯源（演示）",
    publishedAt: "2026-12-23",
    capturedAt: now,
    fullText: true,
  },
];
for (const item of sampleInbox) {
  await col.receive(item).catch(() => {});
}

console.log(
  `Seeded AUSPEX full demo in ${ROOT}: ${brands.length} brands, ${campaigns.length} cases, ${packagingSpecs.length} packaging items (+ WebP/JPG artworks & index), XHS SQLite board, and collection inbox.`,
);

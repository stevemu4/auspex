import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository, digest } from "../lib/archive/repository.ts";
const repo = new BlobCaseRepository(new FileObjectStore(".archive-preview"), "local-preview");
const brandNames = ["柠野", "青果集", "山雾茶社", "昼间咖啡", "野柠", "果序"];
const cats = ["柠檬茶", "果茶", "奶茶", "咖啡", "柠檬茶", "果茶"];
const titles = [
  "× 手游《星渊旅团》",
  "桂花酿系列上市",
  "中秋月光计划",
  "城市漫游快闪",
  "× 插画家「风眠」",
  "秋日双杯组合",
  "校园开学季",
];
for (let b = 0; b < brandNames.length; b++) {
  const now = new Date().toISOString();
  const brand = {
    id: `demo-brand-${b}`,
    name: brandNames[b],
    aliases: [],
    category: cats[b],
    createdAt: now,
    updatedAt: now,
  };
  await repo.putBrand(brand);
  for (let j = 0; j < (b < 2 ? 4 : 3); j++) {
    const n = b * 4 + j,
      id = `demo-case-${n}`,
      start = `2026-${String(9 - Math.floor(j / 2)).padStart(2, "0")}-${String(5 + j * 4).padStart(2, "0")}`,
      end = start.slice(0, 8) + "27";
    if (await repo.get(id)) continue;
    const evidence = Array.from({ length: j === 0 ? 4 : 2 }, (_, i) => ({
      id: `ev-demo-${n}-${i}`,
      caseId: id,
      kind: "text",
      text: `【虚构演示材料】${brand.name} ${titles[j]}。${start} 官宣，活动期间购买双杯套餐得限定杯套。${i ? "限定城市门店参与。" : "限量发售，售完即止。"}`,
      verbatim: ["购买双杯套餐得限定杯套", "限定城市门店参与", "限量发售，售完即止"],
      source: "虚构演示公告",
      observedAt: start,
      uploadedAt: now,
      uploadedBy: "local-preview",
      sha256: digest(`demo-${n}-${i}`),
    }));
    const facts = [
      ["周期", `${start} 至 ${end}`],
      ["机制", "购买双杯套餐得限定杯套"],
      ["门槛", "购买双杯套餐"],
      ["周边", "限定杯套"],
      ["平台", "品牌公众号、门店"],
    ].map(([key, value], i) => ({
      id: `f-demo-${n}-${i}`,
      caseId: id,
      key,
      value,
      evidenceIds: [evidence[i % evidence.length].id],
      confidence: "high",
      ...(j === 0 ? { confirmedBy: "local-preview" } : {}),
    }));
    const runId = `run-demo-${n}`;
    const questions = ["首要目标", "瞄准人群", "预算量级", "内部考核指标", "下一步预判"];
    const answers = [
      "首选解释是推动双杯连带购买；也可能是消化活动物料。公开机制不足以判定内部唯一目标。",
      "购买场景指向结伴消费。是否针对游戏用户，需要更多渠道与客群材料交叉验证。",
      "公开材料不足以估算总预算。仅能确认有限量物料，不能把“限量”直接等同于低预算。",
      "连带率可能是观察指标之一，但没有内部考核口径，不能据此认定 KPI。",
      "若物料仍有库存，可能延续套餐；也可能按期结束。需要后续门店反馈。",
    ];
    const runs =
      j === 0
        ? [
            {
              id: runId,
              createdAt: now,
              model: "虚构演示（未调用模型）",
              promptVersion: "demo-only",
              input: facts,
              status: "success",
              inferences: questions.map((question, i) => ({
                id: `inf-${n}-${i}`,
                caseId: id,
                runId,
                question,
                answer: answers[i],
                tier: i === 0 ? 1 : i === 1 ? 2 : 3,
                factIds: [facts[1].id],
                quoteChecks: [{ factId: facts[1].id, quote: "购买双杯套餐", matched: true }],
              })),
            },
          ]
        : [];
    await repo.save(
      {
        id,
        brandId: brand.id,
        brandName: brand.name,
        category: brand.category,
        type: j === 0 ? "联名" : j === 1 ? "新品" : j === 2 ? "节点" : "渠道",
        title: titles[(j + (b > 3 ? 1 : 0)) % titles.length],
        ip: j === 0 ? { name: "星渊旅团", kind: "游戏" } : undefined,
        start,
        end,
        dateBasis: "官宣",
        mechanic: "购买双杯套餐，随单赠送限定杯套",
        threshold: "双杯套餐",
        merch: ["限定杯套"],
        platforms: ["公众号", "门店"],
        stage: 0,
        evidenceCount: evidence.length,
        ownerId: "local-preview",
        createdAt: now,
        updatedAt: now,
        version: 0,
        requestId: id,
        evidence,
        facts,
        runs,
        signal: {
          reportPublished: false,
          ...(j === 0 ? { reviewDueAt: "2026-09-15" } : {}),
        },
      },
      0,
      id,
    );
  }
}
console.log("Preview fixture: 20 fictional cases; production data untouched.");

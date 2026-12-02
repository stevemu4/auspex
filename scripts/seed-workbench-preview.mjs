import { FileObjectStore } from "../lib/archive/store.ts";
const store = new FileObjectStore(".archive-preview");
const key = "workbench-preview/local-preview.json";
const current = (await store.get(key)) || [];
const entries = [
  {
    id: "integration-preview-plan",
    createdAt: "2026-09-20T04:00:00Z",
    brand: "柠野",
    campaignName: "秋季双杯联名（整合演示）",
    overallConfidence: "low",
    form: {
      brand: "柠野",
      project: "秋季双杯联名（整合演示）",
      campaign: "虚构演示：2026 年 9 月 5 日，双杯联名活动。",
      mechanism: "虚构演示海报：购买双杯套餐赠限定杯套；未记录销量。",
    },
    result: {
      plan_version: "2.0",
      brand: "柠野",
      campaign_name: "秋季双杯联名（整合演示）",
      overall_confidence: "low",
      executive_summary:
        "本条为整合流程的虚构验收方案。公开双杯机制可能提高连带购买，但没有销售与消费者证据，不能确认实际效果。",
      project_snapshot: {
        project_type: "联名",
        timing: "2026 年 9 月 5 日起；结束日未知",
        budget_level: "未知",
        inferred_theme: "未知",
        core_mechanism: ["双杯赠杯套"],
      },
      business_objectives: [
        {
          rank: 1,
          objective: "推动双杯连带购买",
          rationale: "机制存在双杯门槛，但不能确认内部目标。",
          confidence: "推测",
        },
      ],
      sections: [
        {
          n: "01",
          id: "background",
          title: "项目背景与证据",
          confidence: "臆测",
          conclusion: "仅有虚构机制材料，供交互验收。",
          evidence: ["双杯赠杯套"],
          unknowns: ["销量", "活动预算"],
        },
      ],
      signal_noise: { signal: ["双杯门槛"], noise: ["不能从赠品直接推断预算"] },
      coherence: { consistent: [], contradictions: [] },
    },
  },
];
await store.put(key, [...entries, ...current.filter((x) => !entries.some((e) => e.id === x.id))]);
console.log("Added one fictional local history entry; production data is untouched.");

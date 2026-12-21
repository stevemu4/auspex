import assert from "node:assert/strict";
import test from "node:test";

import {
  buildBriefMarkdown,
  buildPrintableDocument,
  markdownToRichHtml,
  sanitizeDocumentFilename,
} from "../app/export-document.ts";

const brief = {
  plan_version: "2.0",
  brand: "林里",
  campaign_name: "世界杯黄皮项目",
  overall_confidence: "medium",
  executive_summary: "这是执行摘要。",
  project_snapshot: {
    project_type: "体育节点营销",
    timing: "6月",
    budget_level: "中等",
    inferred_theme: "看球喝黄皮",
    core_mechanism: ["限定产品", "门店体验"],
  },
  business_objectives: [
    {
      rank: 1,
      objective: "借世界杯节点拉新",
      rationale: "多个公开触点交叉印证。",
      confidence: "推定",
    },
  ],
  strategy_architecture: {
    core_opportunity: "赛事与岭南风味结合",
    master_idea: "把观赛时刻变成产品场景",
    narrative_logic: "赛事热情到产品体验",
    product_story: "黄皮承担差异化记忆",
    experience_role: "门店承接参与感",
  },
  sections: [
    {
      n: "01",
      title: "项目信息与背景还原",
      confidence: "推定",
      conclusion: "围绕世界杯节点展开。",
      reasoning: ["上线节奏集中", "门店同步承接"],
      evidence: ["官宣", "主题门店"],
      unknowns: ["真实预算"],
    },
  ],
  audience_segments: [
    {
      name: "年轻观赛人群",
      profile: "一二线年轻消费者",
      tension: "想参与赛事但缺少线下场景",
      trigger: "赛事话题",
      channels: "小红书、门店",
      confidence: "推测",
    },
  ],
  activation_modules: [
    {
      module: "限定产品",
      role: "承接购买",
      execution: "世界杯期间限时上线",
      confidence: "推定",
    },
  ],
  rollout: [
    {
      phase: "引爆",
      timing: "开赛周",
      objective: "集中曝光",
      channels: "社媒与门店",
      content: "赛事场景内容",
      weight: "高",
      confidence: "推测",
    },
  ],
  coherence: {
    consistent: ["产品与赛事节点一致"],
    contradictions: ["短周期与全国铺开存在张力"],
  },
  signal_noise: {
    signal: ["同步上线"],
    noise: ["常规达人模板"],
  },
  hidden_flags: ["供应链可能限制铺货"],
  intel_value: "值得继续验证门店转化。",
};

test("builds a complete user-facing Markdown brief", () => {
  const markdown = buildBriefMarkdown(brief, {
    generatedAt: new Date("2026-07-29T10:00:00+08:00"),
  });
  assert.match(markdown, /^# 世界杯黄皮项目/m);
  assert.match(markdown, /## 04 · 方案正文/);
  assert.match(markdown, /## 05 · 人群分层/);
  assert.match(markdown, /## 06 · 执行模块/);
  assert.match(markdown, /## 07 · 传播阶段/);
  assert.match(markdown, /## 08 · 证据审计/);
  assert.match(markdown, /真实预算/);
  assert.match(markdown, /行为对意图欠定/);
  assert.doesNotMatch(markdown, /"sections"\s*:/);
});

test("builds rich HTML for Feishu paste and printable PDF output", () => {
  const markdown = buildBriefMarkdown(brief);
  const richHtml = markdownToRichHtml(markdown);
  const printable = buildPrintableDocument(brief);
  assert.match(richHtml, /<h1>世界杯黄皮项目<\/h1>/);
  assert.match(richHtml, /<strong>分析对象：<\/strong> 林里/);
  assert.match(printable, /<!doctype html>/);
  assert.match(printable, /@page \{ size: A4/);
  assert.match(printable, /世界杯黄皮项目/);
  assert.match(printable, /证据审计/);
});

test("creates safe document filenames", () => {
  assert.equal(sanitizeDocumentFilename("世界杯/黄皮：项目?."), "世界杯-黄皮-项目");
});
test("PRD-03 links unique input phrases only, discards untrusted source claims, keeps the old snapshot", async () => {
  const { linkSectionInputs } = await import("../shared/section-references.ts");
  const sections = [
    {
      title: "策略",
      evidence: ["双杯赠挂件", "桂花茶", "并不存在"],
      inputReferences: [{ line: 9, quote: "伪造" }],
    },
  ];
  linkSectionInputs(
    sections,
    "【项目名称】活动\n[事实 f1] 机制：桂花茶双杯赠挂件\n来源：e1 · 门店 · 观察于 2026-09-01\n桂花茶上新",
  );
  assert.deepEqual(
    sections[0].inputReferences.map((r) => r.factId),
    ["f1"],
  );
  const md = buildBriefMarkdown({ ...brief, sections });
  assert.match(md, /输入第 2 行.*f1.*e1.*2026-09-01/);
  assert.doesNotMatch(md, /伪造/);
  assert.match(buildBriefMarkdown(brief), /依据待核/);
});

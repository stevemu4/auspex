import { referenceLines } from "../shared/section-references.ts";
export type ExportConfidence = "推定" | "推测" | "臆测";

export type ExportBrief = {
  plan_version?: string;
  brand?: string;
  campaign_name?: string;
  overall_confidence?: "high" | "medium" | "low";
  executive_summary?: string;
  summary?: string;
  project_snapshot?: {
    project_type?: string;
    timing?: string;
    budget_level?: string;
    inferred_theme?: string;
    core_mechanism?: string[];
  };
  business_objectives?: Array<{
    rank?: number;
    objective: string;
    rationale?: string;
    confidence?: ExportConfidence;
  }>;
  strategy_architecture?: {
    core_opportunity?: string;
    master_idea?: string;
    narrative_logic?: string;
    product_story?: string;
    experience_role?: string;
  };
  sections?: Array<{
    n?: string;
    title: string;
    confidence?: ExportConfidence;
    conclusion?: string;
    content?: string;
    reasoning?: string[];
    evidence?: string[];
    inputReferences?: import("../shared/section-references.ts").SectionReference[];
    unknowns?: string[];
  }>;
  audience_segments?: Array<{
    name: string;
    profile?: string;
    tension?: string;
    trigger?: string;
    channels?: string;
    confidence?: ExportConfidence;
  }>;
  rollout?: Array<{
    phase: string;
    timing?: string;
    objective?: string;
    channels?: string;
    content?: string;
    weight?: string;
    confidence?: ExportConfidence;
  }>;
  activation_modules?: Array<{
    module: string;
    role?: string;
    execution?: string;
    confidence?: ExportConfidence;
  }>;
  coherence?: { consistent?: string[]; contradictions?: string[] };
  signal_noise?: { signal?: string[]; noise?: string[] };
  hidden_flags?: string[];
  intel_value?: string;
};

const CONFIDENCE_LABEL = {
  high: "还原度高",
  medium: "还原度中",
  low: "还原度低",
};

function addList(lines: string[], items?: string[], emptyLabel = "暂无") {
  if (!items?.length) {
    lines.push(`- ${emptyLabel}`);
    return;
  }
  items.forEach((item) => lines.push(`- ${item}`));
}

function addDefinition(lines: string[], label: string, value?: string) {
  lines.push(`- **${label}：** ${value?.trim() || "未知"}`);
}

export function briefDocumentTitle(result: ExportBrief, fallbackBrand = "") {
  return (
    result.campaign_name?.trim() ||
    result.brand?.trim() ||
    fallbackBrand.trim() ||
    "AUSPEX 反推版营销方案"
  );
}

export function sanitizeDocumentFilename(value: string) {
  const normalized = value
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[.\s-]+$/g, "")
    .trim();
  return (normalized || "AUSPEX-反推版营销方案").slice(0, 80);
}

export function buildBriefMarkdown(
  result: ExportBrief,
  options: {
    fallbackBrand?: string;
    generatedAt?: Date;
    references?: import("../shared/section-references.ts").ReferenceContext;
  } = {},
) {
  const fallbackBrand = options.fallbackBrand || "";
  const title = briefDocumentTitle(result, fallbackBrand);
  const brand = result.brand?.trim() || fallbackBrand.trim() || "未识别";
  const overall = CONFIDENCE_LABEL[result.overall_confidence || "medium"] || "还原度中";
  const generatedAt = (options.generatedAt || new Date()).toLocaleString("zh-CN", {
    hour12: false,
  });
  const lines = [
    `# ${title}`,
    "",
    `> AUSPEX · 反推版营销方案 · ${overall}`,
    "",
    `- **分析对象：** ${brand}`,
    `- **生成时间：** ${generatedAt}`,
    `- **版本：** ${result.plan_version || "2.0"}`,
    "",
  ];

  const summary = result.executive_summary || result.summary;
  if (summary?.trim()) {
    lines.push("## 执行摘要", "", summary.trim(), "");
  }

  const snapshot = result.project_snapshot;
  if (snapshot) {
    lines.push("## 01 · 项目速览", "");
    addDefinition(lines, "项目类型", snapshot.project_type);
    addDefinition(lines, "推定周期", snapshot.timing);
    addDefinition(lines, "预算量级", snapshot.budget_level);
    addDefinition(lines, "推定主题", snapshot.inferred_theme);
    addDefinition(lines, "核心玩法", snapshot.core_mechanism?.join("；") || "未识别");
    lines.push("");
  }

  if (result.business_objectives?.length) {
    lines.push("## 02 · 生意目标候选", "");
    result.business_objectives.forEach((item, index) => {
      const confidence = item.confidence ? ` · ${item.confidence}` : "";
      lines.push(`### ${item.rank || index + 1}. ${item.objective}${confidence}`, "");
      if (item.rationale?.trim()) lines.push(item.rationale.trim(), "");
    });
  }

  const strategy = result.strategy_architecture;
  if (strategy) {
    lines.push("## 03 · 策略架构", "");
    addDefinition(lines, "核心机会", strategy.core_opportunity);
    addDefinition(lines, "核心主张", strategy.master_idea);
    addDefinition(lines, "叙事逻辑", strategy.narrative_logic);
    addDefinition(lines, "产品角色", strategy.product_story);
    addDefinition(lines, "体验角色", strategy.experience_role);
    lines.push("");
  }

  if (result.sections?.length) {
    lines.push("## 04 · 方案正文", "");
    result.sections.forEach((section, index) => {
      const number = section.n || String(index + 1).padStart(2, "0");
      const confidence = section.confidence ? ` · ${section.confidence}` : "";
      lines.push(
        `### ${number} ${section.title}${confidence}`,
        "",
        section.conclusion?.trim() || section.content?.trim() || "暂无结论",
        "",
      );
      if (section.reasoning?.length) {
        lines.push("**推导链**", "");
        section.reasoning.forEach((item, reasoningIndex) =>
          lines.push(`${reasoningIndex + 1}. ${item}`),
        );
        lines.push("");
      }
      if (section.evidence?.length) {
        lines.push(`**证据关键词：** ${section.evidence.join(" · ")}`, "");
      }
      lines.push(
        "**生成时输入 · 关键词定位，需核原件**",
        "",
        ...referenceLines(section.inputReferences, options.references).map(
          (line) =>
            "- " +
            line
              .replace(/[\r\n]/g, " ")
              .replace(
                /[<>\[\]]/g,
                (c) => ({ "<": "＜", ">": "＞", "[": "［", "]": "］" })[c] || c,
              ),
        ),
        "",
      );
      if (section.unknowns?.length) {
        lines.push("**待验证**", "");
        addList(lines, section.unknowns);
        lines.push("");
      }
    });
  }

  if (result.audience_segments?.length) {
    lines.push("## 05 · 人群分层", "");
    result.audience_segments.forEach((item, index) => {
      const confidence = item.confidence ? ` · ${item.confidence}` : "";
      lines.push(`### ${index + 1}. ${item.name}${confidence}`, "");
      addDefinition(lines, "画像", item.profile);
      addDefinition(lines, "真实张力", item.tension);
      addDefinition(lines, "内容触发", item.trigger);
      addDefinition(lines, "主要渠道", item.channels);
      lines.push("");
    });
  }

  if (result.activation_modules?.length) {
    lines.push("## 06 · 执行模块", "");
    result.activation_modules.forEach((item, index) => {
      const confidence = item.confidence ? ` · ${item.confidence}` : "";
      lines.push(`### ${index + 1}. ${item.module}${confidence}`, "");
      addDefinition(lines, "策略作用", item.role);
      addDefinition(lines, "推定执行", item.execution);
      lines.push("");
    });
  }

  if (result.rollout?.length) {
    lines.push("## 07 · 传播阶段", "");
    result.rollout.forEach((item, index) => {
      const confidence = item.confidence ? ` · ${item.confidence}` : "";
      lines.push(`### ${index + 1}. ${item.phase}${confidence}`, "");
      addDefinition(lines, "时间", item.timing);
      addDefinition(lines, "阶段目标", item.objective);
      addDefinition(lines, "渠道", item.channels);
      addDefinition(lines, "内容方向", item.content);
      addDefinition(lines, "资源权重", item.weight);
      lines.push("");
    });
  }

  lines.push("## 08 · 证据审计", "");
  if (result.coherence) {
    lines.push("### 动作自洽", "");
    addList(lines, result.coherence.consistent, "暂无可确认项");
    lines.push("", "### 矛盾点", "");
    addList(lines, result.coherence.contradictions, "暂无可确认项");
    lines.push("");
  }
  if (result.signal_noise) {
    lines.push("### 信号", "");
    addList(lines, result.signal_noise.signal, "暂无可确认项");
    lines.push("", "### 噪声", "");
    addList(lines, result.signal_noise.noise, "暂无可确认项");
    lines.push("");
  }
  if (result.hidden_flags?.length) {
    lines.push("### 隐藏目标、约束或盲点", "");
    addList(lines, result.hidden_flags);
    lines.push("");
  }
  if (result.intel_value?.trim()) {
    lines.push("## 09 · 情报价值", "", result.intel_value.trim(), "");
  }

  lines.push(
    "---",
    "",
    "行为对意图欠定。此重建为基于公开证据的推测版方案，不应被视为对方真实内部 brief。",
    "",
    "AUSPEX / REVERSE BRIEF BENCH",
  );

  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function inlineMarkdown(value: string) {
  return escapeHtml(value).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

export function markdownToRichHtml(markdown: string) {
  const lines = markdown.split("\n");
  const html: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listType) html.push(`</${listType}>`);
    listType = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line === "---") {
      closeList();
      html.push("<hr>");
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    const quote = /^>\s+(.+)$/.exec(line);
    if (quote) {
      closeList();
      html.push(`<blockquote>${inlineMarkdown(quote[1])}</blockquote>`);
      continue;
    }
    const ordered = /^\d+\.\s+(.+)$/.exec(line);
    if (ordered) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        html.push("<ol>");
      }
      html.push(`<li>${inlineMarkdown(ordered[1])}</li>`);
      continue;
    }
    const unordered = /^-\s+(.+)$/.exec(line);
    if (unordered) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        html.push("<ul>");
      }
      html.push(`<li>${inlineMarkdown(unordered[1])}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${inlineMarkdown(line)}</p>`);
  }
  closeList();
  return html.join("\n");
}

export function buildPrintableDocument(
  result: ExportBrief,
  options: {
    fallbackBrand?: string;
    generatedAt?: Date;
    references?: import("../shared/section-references.ts").ReferenceContext;
  } = {},
) {
  const markdown = buildBriefMarkdown(result, options);
  const title = briefDocumentTitle(result, options.fallbackBrand);
  const content = markdownToRichHtml(markdown);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 18mm 17mm 20mm; }
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      max-width: 820px;
      color: #1b1d23;
      background: #fff;
      font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      font-size: 11pt;
      line-height: 1.72;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    h1 { margin: 0 0 14px; font-size: 26pt; line-height: 1.22; letter-spacing: -.03em; }
    h2 { margin: 28px 0 12px; padding-top: 10px; border-top: 1.5px solid #141413; color: #141413; font-size: 17pt; break-after: avoid; }
    h3 { margin: 18px 0 8px; font-size: 12.5pt; break-after: avoid; }
    p { margin: 0 0 10px; orphans: 3; widows: 3; }
    ul, ol { margin: 4px 0 12px; padding-left: 1.4em; }
    li { margin: 3px 0; break-inside: avoid; }
    blockquote { margin: 0 0 18px; padding: 10px 13px; border-left: 3px solid #141413; background: #f1f0ea; color: #47443e; }
    hr { margin: 30px 0 16px; border: 0; border-top: 1px solid #d7d8d2; }
    strong { font-weight: 650; }
    @media screen {
      body { padding: 42px 46px 60px; box-shadow: 0 0 50px rgba(27,29,35,.12); }
      html { padding: 24px; background: #e7e8e3; }
    }
    @media print {
      body { max-width: none; }
      h2, h3, blockquote, li { break-inside: avoid; }
    }
  </style>
</head>
<body>${content}</body>
</html>`;
}

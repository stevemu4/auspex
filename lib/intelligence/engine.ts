import type { CaseSummary } from "../archive/domain.ts";
import type { Board } from "../archive/xhs-board.ts";
import {
  extractCraftTaxonomy,
  packagingProfile,
  type Entry as PackagingEntry,
} from "../packaging/library.ts";

export type Citation = {
  code: string;
  kind: "case" | "packaging" | "xhs";
  id: string;
  brand: string;
  title: string;
  href: string;
  detail?: string;
};

export type ConfidenceTier = "推定" | "推测" | "臆测";

export type LayeredFinding = {
  layer: "客观事实" | "样本解读" | "创意建议";
  confidence?: ConfidenceTier;
  text: string;
  citations: string[];
  verifyMetric?: string;
};

export type RadarSignal = {
  id: string;
  severity: "high" | "medium" | "info";
  tag: string;
  title: string;
  summary: string;
  layer: "客观事实" | "样本解读";
  confidence?: ConfidenceTier;
  citations: Citation[];
};

export type ExecutiveRadar = {
  generatedAt: string;
  kpis: {
    totalCases: number;
    recentCases35d: number;
    brandsCount: number;
    packagingCount: number;
    xhsBreakouts: number;
    medianThresholdYuan: number | null;
  };
  signals: RadarSignal[];
  trends: {
    thresholdDistribution: Array<{ label: string; count: number }>;
    ipKinds: Array<{ label: string; count: number }>;
    topCrafts: Array<{ label: string; count: number }>;
    commentSignals: Array<{ category: string; sentiment: string; count: number }>;
  };
  scopeNotes: string[];
};

import { findCases, parseQuestion } from "./query.ts";
export type ResearchReport = {
  question: string;
  engine: "evidence-engine";
  engineNote: string;
  coverage: {
    casesScanned: number;
    casesMatched: number;
    casesShown: number;
    sourceHosts: number;
    packagingMatched: number;
    xhsMatched: number;
  };
  summary: string;
  findings: LayeredFinding[];
  citations: Citation[];
};

export type CompareSynthesis = {
  engine: "evidence-engine";
  summary: string;
  dimensions: Array<{
    label: string;
    values: Array<{ caseId: string; brand: string; value: string }>;
    delta: string;
  }>;
  findings: LayeredFinding[];
  citations: Citation[];
  markdown: string;
};

export type ForwardBriefParams = {
  goal: string;
  category: string;
  season: string;
  targetThreshold: string;
  focusIp?: string;
  referenceCaseIds?: string[];
};

export type ForwardBrief = {
  title: string;
  engine: "evidence-engine";
  engineNote: string;
  concepts: Array<{
    rank: number;
    name: string;
    positioning: string;
    hook: string;
    confidence: ConfidenceTier;
    citations: string[];
  }>;
  mechanismSpec: string;
  packagingSpec: {
    recommendedForms: string[];
    recommendedCrafts: string[];
    visualDirection: string;
    citations: string[];
  };
  riskWatchlist: LayeredFinding[];
  pilotMetrics: string[];
  citations: Citation[];
  markdown: string;
};

/** Citation labels alone never establish independence. Only count verified source keys. */
export function enforceConfidenceCeiling(
  requested: ConfidenceTier,
  citationCodes: string[],
  validCodes: Set<string>,
  verifiedSources: ReadonlyMap<string, string> = new Map(),
): ConfidenceTier {
  const uniqueValid = [...new Set(citationCodes.filter((c) => validCodes.has(c)))];
  if (uniqueValid.length === 0) return "臆测";
  const sources = new Set(
    uniqueValid.map((code) => verifiedSources.get(code)?.trim()).filter(Boolean),
  );
  if (requested === "推定" && sources.size < 2) return "推测";
  return requested;
}

export function extractYuan(text?: string): number | null {
  if (!text) return null;
  const value = text.normalize("NFKC");
  const gates = Array.from(
    value.matchAll(/满\s*¥?\s*(\d{1,3}(?:\.\d{1,2})?)(?![\d.])\s*(?=元|减|赠|送|享|得|可|$)/g),
  );
  if (gates.length > 1) return null;
  if (
    !gates.length &&
    (/折扣|半价|换购|加价|立减|减免|单杯|元起|优惠券|\d+元券|原价|加\s*\d|减\s*\d/.test(value) ||
      value.match(/\d+(?:\.\d+)?/g)?.length !== 1)
  )
    return null;
  const m =
    gates[0] ??
    value.match(/¥\s*(\d{1,3}(?:\.\d{1,2})?)(?![\d.])|(?<![\d.])(\d{1,3}(?:\.\d{1,2})?)\s*元/);
  if (!m) return null;
  const [whole, fraction = ""] = (m[1] ?? m[2]).split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents >= 500 && cents <= 50000 ? cents / 100 : null;
}
function median(sorted: number[]) {
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((Math.round(sorted[middle - 1] * 100) + Math.round(sorted[middle] * 100)) / 2) /
        100;
}
function amount(c: CaseSummary) {
  return c.threshold?.trim()
    ? extractYuan(c.threshold)
    : /满|消费达/.test(c.mechanic || "")
      ? extractYuan(c.mechanic)
      : null;
}
function caseCitation(c: CaseSummary, i: number): Citation {
  return {
    code: "C" + String(i + 1).padStart(2, "0"),
    kind: "case",
    id: c.id,
    brand: c.brandName,
    title: c.title,
    href: "/c/" + encodeURIComponent(c.id),
    detail: c.threshold || c.mechanic,
  };
}
function packageCitation(p: PackagingEntry, i: number): Citation {
  return {
    code: "P" + String(i + 1).padStart(2, "0"),
    kind: "packaging",
    id: p.id,
    brand: p.brand,
    title: p.name,
    href: "/merch/packaging?item=" + encodeURIComponent(p.id),
    detail: p.title,
  };
}
function normalize(s: string) {
  return s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

export function buildExecutiveRadar({
  cases,
  packaging = [],
  xhsBoard = null,
  today = new Date().toISOString().slice(0, 10),
}: {
  cases: CaseSummary[];
  packaging?: PackagingEntry[];
  xhsBoard?: Board | null;
  today?: string;
}): ExecutiveRadar {
  const todayMs = Date.parse(today + "T23:59:59Z") || Date.now();
  const recentCutoff = todayMs - 35 * 86400000;
  const recentCases = cases.filter((c) => {
    const t = Date.parse(c.start || "");
    return t > recentCutoff && t <= todayMs;
  });
  const priced = cases.filter((c) => amount(c) !== null);
  const yuans = priced.map((c) => amount(c)!).sort((a, b) => a - b);
  const medianThresholdYuan = median(yuans);
  const buckets = [
    { label: "低于 ¥30", count: yuans.filter((v) => v < 30).length },
    { label: "¥30 至不足 40", count: yuans.filter((v) => v >= 30 && v < 40).length },
    { label: "¥40 至不足 50", count: yuans.filter((v) => v >= 40 && v < 50).length },
    { label: "¥50 及以上", count: yuans.filter((v) => v >= 50).length },
  ];

  // IP kind distribution
  const ipMap = new Map<string, number>();
  for (const c of cases) {
    const k = c.ip?.kind || (c.type === "联名" ? "其他联名" : "非联名自研");
    ipMap.set(k, (ipMap.get(k) || 0) + 1);
  }
  const ipKinds = [...ipMap.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // Packaging craft adoption
  const craftMap = new Map<string, number>();
  for (const p of packaging) {
    const tax = extractCraftTaxonomy(p);
    for (const tag of [...tax.materials, ...tax.crafts, ...tax.structures]) {
      craftMap.set(tag, (craftMap.get(tag) || 0) + 1);
    }
  }
  const topCrafts = [...craftMap.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  // XHS comment sentiment & breakout notes
  const commentMap = new Map<string, { category: string; sentiment: string; count: number }>();
  for (const row of xhsBoard?.commentDays || []) {
    const key = `${row.category}::${row.sentiment}`;
    const prev = commentMap.get(key) || {
      category: row.category,
      sentiment: row.sentiment,
      count: 0,
    };
    prev.count += row.n;
    commentMap.set(key, prev);
  }
  const commentSignals = [...commentMap.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  const likesList = (xhsBoard?.notes || [])
    .map((n) => n.likes ?? 0)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const medianLikes = median(likesList) ?? 0;
  const breakouts = (xhsBoard?.notes || [])
    .filter((n) => medianLikes > 0 && (n.likes ?? 0) >= medianLikes * 1.4)
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));

  // Build prioritized cross-module signals
  const signals: RadarSignal[] = [];

  if (breakouts[0]) {
    const top = breakouts[0];
    const ratio = medianLikes > 0 ? ((top.likes ?? 0) / medianLikes).toFixed(1) : "—";
    const cites: Citation[] = [
      {
        code: "X01",
        kind: "xhs",
        id: top.id,
        brand: top.brand,
        title: top.title,
        href: "/admin/collection/brands",
        detail: `${top.likes ?? 0} 赞 / ${top.collects ?? 0} 藏`,
      },
    ];
    signals.push({
      id: `sig-xhs-${top.id}`,
      severity: "high",
      tag: `点赞样本 · ${ratio}× 中位数`,
      title: `${top.brand}「${top.title.slice(0, 32)}」点赞数高于样本中位数`,
      summary: `小红书官号单帖获 ${top.likes ?? 0} 赞、${top.collects ?? 0} 藏，为点赞数大于零的样本中位数的 ${ratio} 倍。`,
      layer: "客观事实",
      citations: cites,
    });
  }

  if (priced.length) {
    const high = yuans.filter((v) => v >= 36).length;
    const references = [...priced]
      .sort((a, b) => amount(a)! - amount(b)!)
      .slice(Math.floor((priced.length - 1) / 2), Math.floor(priced.length / 2) + 1);
    signals.push({
      id: "threshold",
      severity: "info",
      tag: "全库门槛样本",
      title: `门槛中位数 ¥${medianThresholdYuan}`,
      summary: `可识别金额的 ${priced.length} 份案卷中，${high} 份达到 36 元。含已录入的预告，列出中位样本供复核。`,
      layer: "客观事实",
      citations: references.map(caseCitation),
    });
  }
  const tag = topCrafts[0];
  if (tag) {
    const samples = packaging.filter((p) => {
      const t = extractCraftTaxonomy(p);
      return [...t.materials, ...t.structures, ...t.crafts].includes(tag.label);
    });
    signals.push({
      id: "materials",
      severity: "info",
      tag: "包装资料",
      title: `${tag.label} · ${samples.length} 件`,
      summary: `按 ${packaging.length} 件包材的文字描述统计，材质与工艺以实物核样为准。`,
      layer: "客观事实",
      citations: samples.slice(0, 2).map(packageCitation),
    });
  }
  if (commentSignals.length)
    signals.push({
      id: "comments",
      severity: "info",
      tag: "官号看板",
      title: commentSignals[0].category,
      summary: `当前评论分类样本中有 ${commentSignals[0].count} 条，该数量仅代表已采集评论。`,
      layer: "客观事实",
      citations: [
        {
          id: "comments",
          kind: "xhs",
          code: "X02",
          brand: "评论统计",
          title: "查看分类",
          href: "/admin/collection/brands",
        },
      ],
    });
  const scopeNotes = [
    `门槛统计纳入 ${priced.length} / ${cases.length} 份，排除 ${cases.length - priced.length} 份。单杯起价、换购加价、折扣、多个门槛与缺少明确金额的记录不纳入。`,
    `覆盖可见案卷 ${cases.length} 份（近 35 天开始 ${recentCases.length} 份）`,
    packaging.length
      ? `已联动包材图鉴 ${packaging.length} 件`
      : "包材图鉴未授权或为空（按账号权限隔离）",
    xhsBoard ? `已联动小红书官号笔记 ${xhsBoard.notes.length} 篇` : "小红书官号数据未授权或未接入",
  ];

  return {
    generatedAt: new Date().toISOString(),
    kpis: {
      totalCases: cases.length,
      recentCases35d: recentCases.length,
      brandsCount: new Set(cases.map((c) => c.brandId)).size,
      packagingCount: packaging.length,
      xhsBreakouts: breakouts.length,
      medianThresholdYuan,
    },
    signals,
    trends: {
      thresholdDistribution: buckets,
      ipKinds,
      topCrafts,
      commentSignals,
    },
    scopeNotes,
  };
}

export function runCrossModuleResearch({
  verified = new Map<string, string>(),
  question,
  cases,
  packaging = [],
  xhsBoard = null,
}: {
  question: string;
  verified?: ReadonlyMap<string, string>;
  cases: CaseSummary[];
  packaging?: PackagingEntry[];
  xhsBoard?: Board | null;
}): ResearchReport {
  const { terms: tokens, since, today } = parseQuestion(question);
  const extra = new Map<string, string>();
  for (const p of packaging)
    extra.set(p.project, [extra.get(p.project), "包材", p.form, p.name, p.details].join(" "));
  const matches = findCases(cases, question, extra);
  const matchedCases = matches.slice(0, 8);
  const scoreText = (text: string, date?: string) => {
    if (since && (!date || date < since || date > today)) return 0;
    const low = normalize(text);
    return tokens.every((t) => low.includes(t) || (t === "门槛" && /¥|满[0-9]/.test(text))) &&
      (tokens.length || since)
      ? 1
      : 0;
  };
  const matchedPkgs = packaging
    .map((p) => {
      const tax = extractCraftTaxonomy(p);
      return {
        p,
        score: scoreText(
          [
            "包材",
            p.date,
            p.brand,
            p.name,
            p.form,
            p.title,
            p.details,
            p.access,
            ...tax.materials,
            ...tax.crafts,
            ...tax.structures,
            p.photos[0]?.rating?.style,
          ]
            .filter(Boolean)
            .join(" "),
          p.date,
        ),
      };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.p);

  const matchedXhs = (xhsBoard?.notes || [])
    .map((n) => ({
      n,
      score: scoreText([n.brand, n.title, n.excerpt, n.topic, ...n.tags].join(" ")),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.n.likes ?? 0) - (a.n.likes ?? 0))
    .slice(0, 5)
    .map((x) => x.n);

  const citations: Citation[] = [];
  const caseCodes: string[] = [];
  const pkgCodes: string[] = [];
  const xhsCodes: string[] = [];

  for (const [i, c] of matchedCases.entries()) {
    const code = `C${String(i + 1).padStart(2, "0")}`;
    caseCodes.push(code);
    citations.push({
      code,
      kind: "case",
      id: c.id,
      brand: c.brandName,
      title: c.title,
      href: `/c/${encodeURIComponent(c.id)}`,
      detail: [c.start, c.threshold || c.mechanic].filter(Boolean).join(" · "),
    });
  }
  for (const [i, p] of matchedPkgs.entries()) {
    const code = `P${String(i + 1).padStart(2, "0")}`;
    pkgCodes.push(code);
    citations.push({
      code,
      kind: "packaging",
      id: p.id,
      brand: p.brand,
      title: `${p.name}（${p.form}）`,
      href: `/merch/packaging?item=${encodeURIComponent(p.id)}`,
      detail: p.access || p.details.slice(0, 48),
    });
  }
  for (const [i, n] of matchedXhs.entries()) {
    const code = `X${String(i + 1).padStart(2, "0")}`;
    xhsCodes.push(code);
    citations.push({
      code,
      kind: "xhs",
      id: n.id,
      brand: n.brand,
      title: n.title,
      href: "/admin/collection/brands",
      detail: `${n.likes ?? 0} 赞 · ${n.collects ?? 0} 藏`,
    });
  }

  const findings: LayeredFinding[] = [];
  for (const [i, c] of matchedCases.slice(0, 3).entries())
    findings.push({
      layer: "客观事实",
      text: `${c.brandName} · ${c.title}（${c.start || "日期待核"}） · ${c.threshold || c.mechanic || "门槛待核"}`,
      citations: [caseCodes[i]],
    });
  if (matchedPkgs.length)
    findings.push({
      layer: "客观事实",
      text: `相关包材样本包括${[...new Set(matchedPkgs.map((p) => p.form))].join("、")}。`,
      citations: pkgCodes,
    });
  if (matchedXhs.length)
    findings.push({
      layer: "客观事实",
      text: `官号样本 · ${matchedXhs[0].title}`,
      citations: [xhsCodes[0]],
    });
  const sources = new Map(matchedCases.map((c, i) => [caseCodes[i], verified.get(c.id) || ""]));
  const sourceHosts = new Set([...sources.values()].filter(Boolean)).size;
  if (citations.length) {
    const projects = new Set([
      ...matchedCases.map((c) => c.id),
      ...matchedPkgs.map((p) => p.project),
    ]);
    const sample = matchedPkgs[0]?.form || matchedCases[0]?.type || "官号内容";
    findings.push({
      layer: "样本解读",
      confidence: enforceConfidenceCeiling(
        "推测",
        citations.map((c) => c.code),
        new Set(citations.map((c) => c.code)),
        sources,
      ),
      text: `可围绕「${sample}」核对相近活动的参与方式。涉及 ${projects.size} 个项目，匹配记录可能同源，不能推断销售表现。`,
      citations: citations.map((c) => c.code),
    });
    findings.push({
      layer: "创意建议",
      text: `以「${citations[0].title}」为参考，选同档期、同价位的常规款做对照，先试一个变量。`,
      citations: [citations[0].code],
      verifyMetric: "对照门店的核销率与单笔成本",
    });
  }
  const summary = citations.length
    ? `「${question}」相关样本 · 案卷命中 ${matches.length} 份，展示 ${matchedCases.length} 份，包材 ${matchedPkgs.length} 件，官号笔记 ${matchedXhs.length} 篇。`
    : "暂无依据，请缩短关键词或更换主题。";
  return {
    question,
    engine: "evidence-engine",
    engineNote: `按条件同时匹配，跨库含关联包材。案卷按活动日排序，最多展示 8 份、包材 6 件、笔记 5 篇。引用案卷已确认事实涉及 ${sourceHosts} 个去重来源站点，无法证明来源独立，解读仅作推测。`,
    coverage: {
      casesScanned: cases.length,
      casesMatched: matches.length,
      casesShown: matchedCases.length,
      sourceHosts,
      packagingMatched: matchedPkgs.length,
      xhsMatched: matchedXhs.length,
    },
    summary,
    findings,
    citations,
  };
}

export function buildCompetitorMatrix({
  cases,
  packaging = [],
}: {
  cases: CaseSummary[];
  packaging?: PackagingEntry[];
}): CompareSynthesis {
  if (cases.length < 2 || new Set(cases.map((c) => c.id)).size !== cases.length)
    throw Error("INVALID_FIELDS");
  const citations = cases.map(caseCitation);
  const pkgByProject = new Map<string, PackagingEntry[]>();
  for (const p of packaging) {
    const arr = pkgByProject.get(p.project) || [];
    arr.push(p);
    pkgByProject.set(p.project, arr);
  }

  const getCraftText = (c: CaseSummary) => {
    const list = pkgByProject.get(c.id) || [];
    if (!list.length) return c.merch.join("、") || "未收录包材";
    const tags = new Set<string>();
    for (const item of list) {
      const t = extractCraftTaxonomy(item);
      for (const x of [...t.materials, ...t.crafts]) tags.add(x);
    }
    return `${list.map((x) => x.form).join("/")}（${[...tags].slice(0, 4).join("、") || "常规"}）`;
  };

  const dims: Array<{ label: string; extract: (c: CaseSummary) => string }> = [
    {
      label: "营销类型与IP",
      extract: (c) => (c.ip?.name ? `${c.type} · ${c.ip.name}（${c.ip.kind}）` : c.type),
    },
    { label: "参与门槛", extract: (c) => c.threshold || "未记录" },
    { label: "核心机制", extract: (c) => c.mechanic || "未记录" },
    { label: "包材与周边工艺", extract: getCraftText },
    { label: "传播与落地渠道", extract: (c) => c.platforms.join("、") || "未记录" },
  ];

  const dimensions = dims.map((d) => {
    const values = cases.map((c) => ({ caseId: c.id, brand: c.brandName, value: d.extract(c) }));
    const unique = new Set(values.map((v) => v.value));
    return {
      label: d.label,
      values,
      delta: unique.size > 1 ? "记录不同" : "记录一致",
    };
  });

  const yuans = cases.map((c) => ({
    brand: c.brandName,
    yuan: amount(c),
  }));
  const priced = yuans.filter((x) => x.yuan !== null) as Array<{ brand: string; yuan: number }>;

  const findings: LayeredFinding[] = [
    {
      layer: "客观事实",
      text:
        priced.length >= 2
          ? `对比组内价格门槛跨度为 ¥${Math.min(...priced.map((x) => x.yuan))} 至 ¥${Math.max(...priced.map((x) => x.yuan))}（${priced.map((x) => `${x.brand} ¥${x.yuan}`).join(" vs ")}）。`
          : `本次对比涵盖 ${cases.map((c) => `${c.brandName}（${c.type}）`).join("、")}，差异项共 ${dimensions.filter((d) => d.delta === "记录不同").length} 项。`,
      citations: citations.map((c) => c.code),
    },
  ];
  const delta = dimensions.filter((d) => d.delta === "记录不同").map((d) => d.label);
  findings.push({
    layer: "客观事实",
    text: delta.length
      ? "记录不同的维度有 " + delta.join("、") + "。文字不同不代表效果差异。"
      : "当前维度记录一致，暂无法区分活动表现。",
    citations: citations.map((c) => c.code),
  });
  if (delta.length)
    findings.push({
      layer: "创意建议",
      text: `固定其他条件，围绕「${delta[0]}」做对照试验，核对实际转化与成本。`,
      citations: citations.map((c) => c.code),
      verifyMetric: "同周期核销率与单笔成本",
    });
  const mdLines = [
    `# AUSPEX 竞品自动深度对比简报`,
    ``,
    `> 对比对象：${cases.map((c, i) => `[C0${i + 1}] ${c.brandName} · ${c.title}`).join(" ｜ ")}`,
    ``,
    `## 一、核心维度同题异解矩阵`,
    ``,
    `| 对比维度 | ${cases.map((c) => c.brandName).join(" | ")} | 差异判定 |`,
    `| --- | ${cases.map(() => "---").join(" | ")} | --- |`,
    ...dimensions.map(
      (d) =>
        `| ${d.label} | ${d.values.map((v) => v.value.replace(/\|/g, "\\|")).join(" | ")} | ${d.delta} |`,
    ),
    ``,
    `## 二、分层研判（事实 / 推断 / 建议）`,
    ...findings.map(
      (f) =>
        `- **【${f.layer}${f.confidence ? ` · ${f.confidence}` : ""}】** ${f.text}（出处：${f.citations.join(", ")}）`,
    ),
  ];

  return {
    engine: "evidence-engine",
    summary: `已完成 ${cases.length} 份案卷的跨维度自动拆解，识别出 ${dimensions.filter((d) => d.delta === "记录不同").length} 个核心差异点。`,
    dimensions,
    findings,
    citations,
    markdown: mdLines.join("\n"),
  };
}

export function generateForwardBrief({
  params,
  cases,
  packaging = [],
}: {
  params: ForwardBriefParams;
  cases: CaseSummary[];
  packaging?: PackagingEntry[];
  xhsBoard?: Board | null;
}): ForwardBrief {
  const explicit = params.referenceCaseIds?.length;
  const terms = [
    params.focusIp,
    params.category,
    params.season,
    params.targetThreshold.match(/双杯|单杯|三杯|礼盒/)?.[0],
  ]
    .flatMap((x) => (x || "").split(/[ /、]+/))
    .filter((x) => x.length > 1);
  const relevant = (s: string) => terms.some((t) => s.includes(t));
  const refCases = cases
    .filter((c) =>
      explicit
        ? params.referenceCaseIds!.includes(c.id)
        : relevant(
            [c.title, c.brandName, c.ip?.name, c.category, c.threshold, c.mechanic].join(" "),
          ),
    )
    .slice(0, 6);
  const projects = new Set(refCases.map((c) => c.id));
  const topPkgs = packaging
    .filter((p) => projects.has(p.project) || (!explicit && relevant(p.title + " " + p.name)))
    .sort(
      (a, b) => (packagingProfile(b).visualScore ?? -1) - (packagingProfile(a).visualScore ?? -1),
    )
    .slice(0, 3);
  const citations = [...refCases.map(caseCitation), ...topPkgs.map(packageCitation)];
  const note = citations.length
    ? "参考库内相关样本。以下为规则生成的灵感草案，须验证。"
    : "暂无依据，仅提供灵感模板。请先补充可比项目。";
  const title = params.season + " · " + params.category + " 企划草案";
  const forms = [...new Set(topPkgs.map((p) => p.form))];
  const crafts = [...new Set(topPkgs.flatMap((p) => extractCraftTaxonomy(p).crafts))];
  const packagingSpec = {
    recommendedForms: forms.length ? forms : ["待选样"],
    recommendedCrafts: crafts.length ? crafts : ["待核样"],
    visualDirection: "在手持、桌面与外卖情境逐一核对识别度。",
    citations: citations.filter((c) => c.kind === "packaging").map((c) => c.code),
  };
  const mechanismSpec = `目标为${params.goal}。先按「${params.targetThreshold}」测算，再和同店常规方案对照。`;
  const concepts: ForwardBrief["concepts"] = [
    {
      rank: 1,
      name: params.category + " · " + (forms[0] || "包材") + "小样",
      positioning: `围绕${params.goal}，用现有规格先做一款${params.season}主题小样。`,
      hook: topPkgs.length
        ? "参考「" + topPkgs[0].name + "」的结构，单独验证成本及便利性。"
        : "测试材质和承重，核对起订量后再定型。",
      confidence: topPkgs.length ? "推测" : "臆测",
      citations: packagingSpec.citations,
    },
    {
      rank: 2,
      name: (params.focusIp || params.season) + " · 门店试点",
      positioning: "以" + params.targetThreshold + "为试点条件，对照日常门店表现。",
      hook: refCases.length
        ? "以「" + refCases[0].title + "」为灵感对照，记录促销条件的差异。"
        : "先在同一商圈收集反馈，再决定是否扩大试点。",
      confidence: refCases.length ? "推测" : "臆测",
      citations: citations.filter((c) => c.kind === "case").map((c) => c.code),
    },
  ];
  const pilotMetrics = ["同店同期核销率变化", "每笔订单的包材成本", "顾客反馈与打包耗时"];
  const riskWatchlist: LayeredFinding[] = [
    { layer: "创意建议", text: "核对供应商报价、打样周期与授权范围后再决定投放。", citations: [] },
  ];
  const markdown = [
    "# " + title,
    note,
    mechanismSpec,
    "## 可验证假设",
    ...concepts.map(
      (c) => "### " + c.name + "\n" + c.positioning + " " + c.hook + " " + c.citations.join(" "),
    ),
    "参考形态和工艺线索 · " + [...forms, ...crafts].join("、"),
    packagingSpec.visualDirection,
    riskWatchlist[0].text,
    ...pilotMetrics.map((m) => "- [ ] " + m),
    ...citations.map((c) => "- [" + c.code + "] " + c.title + " " + c.href),
  ].join("\n\n");
  return {
    title,
    engine: "evidence-engine",
    engineNote: note,
    concepts,
    mechanismSpec,
    packagingSpec,
    riskWatchlist,
    pilotMetrics,
    citations,
    markdown,
  };
}

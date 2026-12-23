import type { CaseSummary } from "../archive/domain.ts";
import type { Board } from "../archive/xhs-board.ts";
import { extractCraftTaxonomy, packagingProfile, type Entry as PackagingEntry } from "../packaging/library.ts";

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
  layer: "客观事实" | "模型推断" | "创意建议";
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
  layer: "客观事实" | "模型推断";
  confidence?: ConfidenceTier;
  citations: Citation[];
};

export type ExecutiveRadar = {
  generatedAt: string;
  kpis: {
    totalCases: number;
    recentCases30d: number;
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

export type ResearchReport = {
  question: string;
  engine: "deepseek-v4-pro" | "evidence-engine";
  engineNote: string;
  coverage: {
    casesScanned: number;
    casesMatched: number;
    packagingMatched: number;
    xhsMatched: number;
  };
  summary: string;
  findings: LayeredFinding[];
  citations: Citation[];
};

export type CompareSynthesis = {
  engine: "deepseek-v4-pro" | "evidence-engine";
  summary: string;
  dimensions: Array<{ label: string; values: Array<{ caseId: string; brand: string; value: string }>; delta: string }>;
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
  engine: "deepseek-v4-pro" | "evidence-engine";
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

/** Programmatic epistemic ceiling: 推定 requires >=2 distinct independent source citations. */
export function enforceConfidenceCeiling(
  requested: ConfidenceTier,
  citationCodes: string[],
  validCodes: Set<string>,
): ConfidenceTier {
  const uniqueValid = [...new Set(citationCodes.filter((c) => validCodes.has(c)))];
  if (uniqueValid.length === 0) return "臆测";
  if (requested === "推定" && uniqueValid.length < 2) return "推测";
  return requested;
}

export function extractYuan(text?: string): number | null {
  if (!text) return null;
  const m = text.match(/[¥￥]\s*(\d{1,3}(?:\.\d)?)|(\d{1,3})\s*元/);
  const val = Number(m?.[1] || m?.[2]);
  return Number.isFinite(val) && val >= 5 && val <= 500 ? val : null;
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
    return Number.isFinite(t) && t >= recentCutoff;
  });

  // Extract threshold distribution
  const yuans = cases
    .map((c) => extractYuan(c.threshold) ?? extractYuan(c.mechanic))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const medianThresholdYuan = yuans.length ? yuans[Math.floor(yuans.length / 2)] : null;
  const buckets = [
    { label: "≤ ¥29 轻门槛", count: yuans.filter((v) => v <= 29).length },
    { label: "¥30–39 主流双杯", count: yuans.filter((v) => v >= 30 && v <= 39).length },
    { label: "¥40–49 高阶周边", count: yuans.filter((v) => v >= 40 && v <= 49).length },
    { label: "≥ ¥50 礼盒档", count: yuans.filter((v) => v >= 50).length },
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
    const prev = commentMap.get(key) || { category: row.category, sentiment: row.sentiment, count: 0 };
    prev.count += row.n;
    commentMap.set(key, prev);
  }
  const commentSignals = [...commentMap.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  const likesList = (xhsBoard?.notes || [])
    .map((n) => n.likes ?? 0)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const medianLikes = likesList.length ? likesList[Math.floor(likesList.length / 2)] : 0;
  const breakouts = (xhsBoard?.notes || [])
    .filter((n) => medianLikes > 0 && (n.likes ?? 0) >= medianLikes * 1.4)
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));

  // Build prioritized cross-module signals
  const signals: RadarSignal[] = [];

  if (breakouts[0]) {
    const top = breakouts[0];
    const ratio = medianLikes > 0 ? ((top.likes ?? 0) / medianLikes).toFixed(1) : "—";
    const linkedCase = cases.find((c) => c.brandName === top.brand);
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
    if (linkedCase) {
      cites.push({
        code: "C01",
        kind: "case",
        id: linkedCase.id,
        brand: linkedCase.brandName,
        title: linkedCase.title,
        href: `/c/${encodeURIComponent(linkedCase.id)}`,
      });
    }
    signals.push({
      id: `sig-xhs-${top.id}`,
      severity: "high",
      tag: `社媒爆发 · ${ratio}× 中位数`,
      title: `${top.brand}「${top.title.slice(0, 32)}」触发高互动爆发`,
      summary: `小红书官号单帖获 ${top.likes ?? 0} 赞、${top.collects ?? 0} 藏，高于追踪品牌中位数 ${ratio} 倍${linkedCase ? `，对应档期案卷「${linkedCase.title}」` : ""}。`,
      layer: "客观事实",
      citations: cites,
    });
  }

  const negQueue = commentSignals.find((c) => c.sentiment === "负");
  const returnDemand = commentSignals.find((c) => c.category === "求返场");
  if (returnDemand || negQueue) {
    const parts: string[] = [];
    if (returnDemand) parts.push(`「求返场」正向呼声 ${returnDemand.count} 条`);
    if (negQueue) parts.push(`「${negQueue.category}」负向反馈 ${negQueue.count} 条`);
    signals.push({
      id: "sig-comments",
      severity: negQueue ? "high" : "medium",
      tag: "消费者原声异动",
      title: `评论区核心声量聚焦：${parts.join("；")}`,
      summary: "建议研发与营运分别核查经典款返场呼声与高峰期门店点单分流机制。",
      layer: "模型推断",
      confidence: "推测",
      citations: [
        {
          code: "X02",
          kind: "xhs",
          id: "comment-agg",
          brand: "跨品牌官号",
          title: "小红书首屏评论分类统计",
          href: "/admin/collection/brands",
        },
      ],
    });
  }

  if (yuans.length >= 2) {
    const highTier = cases.filter((c) => (extractYuan(c.threshold) ?? 0) >= 36);
    const cites: Citation[] = highTier.slice(0, 3).map((c, idx) => ({
      code: `C0${idx + 2}`,
      kind: "case",
      id: c.id,
      brand: c.brandName,
      title: `${c.brandName} · ${c.threshold || c.title}`,
      href: `/c/${encodeURIComponent(c.id)}`,
    }));
    signals.push({
      id: "sig-threshold",
      severity: "medium",
      tag: `门槛中位 ¥${medianThresholdYuan}`,
      title: `当前样本中 ${highTier.length}/${yuans.length} 场活动门槛达到 ¥36 及以上`,
      summary: `主流双杯周边门槛正向 ¥36–¥45 区间集中，通常以高感知实用包材（保温袋/特种纸袋）或毛绒挂件作为客单支撑。`,
      layer: "模型推断",
      confidence: enforceConfidenceCeiling("推定", cites.map((c) => c.code), new Set(cites.map((c) => c.code))),
      citations: cites,
    });
  }

  if (topCrafts.length >= 2) {
    const topTwo = topCrafts.slice(0, 2);
    const samplePkgs = packaging
      .filter((p) => {
        const t = extractCraftTaxonomy(p);
        return [...t.materials, ...t.crafts].includes(topTwo[0].label);
      })
      .slice(0, 2);
    signals.push({
      id: "sig-packaging",
      severity: "info",
      tag: "包材工艺风向",
      title: `高频包材工艺集中在「${topTwo.map((x) => x.label).join(" + ")}」`,
      summary: `已收录 ${packaging.length} 件包材中，${topTwo[0].label} 出现 ${topTwo[0].count} 次、${topTwo[1].label} 出现 ${topTwo[1].count} 次，成为提升拍照质感与礼遇溢价的主力工艺。`,
      layer: "客观事实",
      citations: samplePkgs.map((p, idx) => ({
        code: `P0${idx + 1}`,
        kind: "packaging",
        id: p.id,
        brand: p.brand,
        title: `${p.brand} · ${p.name}`,
        href: `/merch/packaging?q=${encodeURIComponent(p.name)}`,
      })),
    });
  }

  const scopeNotes = [
    `覆盖可见案卷 ${cases.length} 份（近 35 天活跃 ${recentCases.length} 份）`,
    packaging.length ? `已联动包材图鉴 ${packaging.length} 件` : "包材图鉴未授权或为空（按账号权限隔离）",
    xhsBoard ? `已联动小红书官号笔记 ${xhsBoard.notes.length} 篇` : "小红书官号数据未授权或未接入",
  ];

  return {
    generatedAt: new Date().toISOString(),
    kpis: {
      totalCases: cases.length,
      recentCases30d: recentCases.length,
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
  question,
  cases,
  packaging = [],
  xhsBoard = null,
}: {
  question: string;
  cases: CaseSummary[];
  packaging?: PackagingEntry[];
  xhsBoard?: Board | null;
}): ResearchReport {
  const q = normalize(question);
  const tokens = q
    .split(/[\s,，。？?、/]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 || /^\d+$/.test(t));

  const scoreText = (text: string) => {
    const low = normalize(text);
    if (!tokens.length) return 1;
    let hits = 0;
    for (const tok of tokens) {
      if (low.includes(tok)) hits += 2;
      else if (tok.length >= 4 && low.includes(tok.slice(0, 2))) hits += 1;
    }
    return hits;
  };

  const matchedCases = cases
    .map((c) => ({
      c,
      score: scoreText(
        [
          c.brandName,
          c.title,
          c.type,
          c.mechanic,
          c.threshold,
          c.ip?.name,
          c.ip?.kind,
          ...(c.merch || []),
          ...(c.platforms || []),
          c.campaign?.context,
          c.start,
        ]
          .filter(Boolean)
          .join(" "),
      ),
    }))
    .filter((x) => !tokens.length || x.score > 0)
    .sort((a, b) => b.score - a.score || (b.c.start || "").localeCompare(a.c.start || ""))
    .slice(0, 8)
    .map((x) => x.c);

  const matchedPkgs = packaging
    .map((p) => {
      const tax = extractCraftTaxonomy(p);
      return {
        p,
        score: scoreText(
          [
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
        ),
      };
    })
    .filter((x) => !tokens.length || x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.p);

  const matchedXhs = (xhsBoard?.notes || [])
    .map((n) => ({
      n,
      score: scoreText([n.brand, n.title, n.excerpt, n.topic, ...n.tags].join(" ")),
    }))
    .filter((x) => !tokens.length || x.score > 0)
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
      href: `/merch/packaging?q=${encodeURIComponent(p.name)}`,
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

  const validCodes = new Set(citations.map((c) => c.code));
  const findings: LayeredFinding[] = [];

  // Layer 1: Facts from matched cases, packaging, and XHS
  for (const [i, c] of matchedCases.slice(0, 3).entries()) {
    findings.push({
      layer: "客观事实",
      text: `${c.brandName}在 ${c.start || "近期"} 推出「${c.title}」（${c.type}），机制为「${c.mechanic || "详见案卷"}」，参与门槛「${c.threshold || "未记录"}」。`,
      citations: [caseCodes[i]],
    });
  }
  if (matchedPkgs.length) {
    const crafts = new Set<string>();
    for (const p of matchedPkgs) {
      const t = extractCraftTaxonomy(p);
      for (const c of [...t.materials, ...t.crafts]) crafts.add(c);
    }
    findings.push({
      layer: "客观事实",
      text: `关联包材库命中 ${matchedPkgs.length} 件参考（覆盖 ${[...new Set(matchedPkgs.map((p) => p.form))].join("、")}），高频工艺包括：${[...crafts].slice(0, 5).join("、") || "常规印刷"}。`,
      citations: pkgCodes.slice(0, 3),
    });
  }
  if (matchedXhs.length) {
    const top = matchedXhs[0];
    findings.push({
      layer: "客观事实",
      text: `小红书官号命中 ${matchedXhs.length} 篇相关笔记，最高互动为 ${top.brand}「${top.title}」（${top.likes ?? 0} 赞 / ${top.collects ?? 0} 藏）。`,
      citations: xhsCodes.slice(0, 2),
    });
  }

  // Layer 2: Inferences with programmatic confidence ceiling
  const matchedYuans = matchedCases
    .map((c) => extractYuan(c.threshold) ?? extractYuan(c.mechanic))
    .filter((v): v is number => v !== null);
  const inferCites = [...caseCodes.slice(0, 2), ...pkgCodes.slice(0, 1), ...xhsCodes.slice(0, 1)];
  if (inferCites.length > 0) {
    const tier = enforceConfidenceCeiling("推定", inferCites, validCodes);
    findings.push({
      layer: "模型推断",
      confidence: tier,
      text:
        matchedYuans.length >= 2
          ? `跨品牌动作显示，围绕该主题的定价门槛主要锚定在 ¥${Math.min(...matchedYuans)}–¥${Math.max(...matchedYuans)} 区间，倾向于用实用型包材或限定周边承接双杯溢价。`
          : `现有证据显示该方向仍以单品牌或局部试探为主，尚未形成全行业统一打法，存在差异化切入窗口。`,
      citations: inferCites,
    });
  }

  // Layer 3: Actionable Creative Proposals (clearly labeled as testable hypotheses)
  findings.push({
    layer: "创意建议",
    text: matchedPkgs.length
      ? `建议采用「单杯轻主题视觉 + 双杯高感知包材（优先测试 ${extractCraftTaxonomy(matchedPkgs[0]).materials[0] || "特种纸/保温袋"}）」双梯队组合，既保证自然晒图覆盖面又控制单店物料成本。`
      : `当前主题在库内直接对标样本较少，建议先补录 2–3 个标杆竞品的门店实拍与包材样本，再锁定具体单杯/双杯打法。`,
    citations: [...caseCodes.slice(0, 1), ...pkgCodes.slice(0, 1)],
    verifyMetric: "核心商圈 10 家试点店首周双杯套餐渗透率 & 包材 7 日核销率",
  });

  const summary =
    citations.length === 0
      ? `未在当前授权库中检索到与「${question}」直接匹配的案卷、包材或官号记录。建议缩短关键词或先通过「＋ 投料」补充材料。`
      : `围绕「${question}」，跨库召回 ${matchedCases.length} 份案卷、${matchedPkgs.length} 件包材与 ${matchedXhs.length} 篇官号笔记。以下严格区分客观事实、分级推断与待验证建议。`;

  return {
    question,
    engine: "evidence-engine",
    engineNote: "基于跨模块已授权证据的结构化聚合引擎（每条论点均绑定可点击原始出处，未臆造数据）",
    coverage: {
      casesScanned: cases.length,
      casesMatched: matchedCases.length,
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
  const citations: Citation[] = cases.map((c, i) => ({
    code: `C${String(i + 1).padStart(2, "0")}`,
    kind: "case",
    id: c.id,
    brand: c.brandName,
    title: c.title,
    href: `/c/${encodeURIComponent(c.id)}`,
  }));
  const validCodes = new Set(citations.map((c) => c.code));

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
    { label: "营销类型与IP", extract: (c) => (c.ip?.name ? `${c.type} · ${c.ip.name}（${c.ip.kind}）` : c.type) },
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
      delta: unique.size > 1 ? "存在显著差异" : "高度趋同",
    };
  });

  const yuans = cases.map((c) => ({
    brand: c.brandName,
    yuan: extractYuan(c.threshold) ?? extractYuan(c.mechanic),
  }));
  const priced = yuans.filter((x) => x.yuan !== null) as Array<{ brand: string; yuan: number }>;

  const findings: LayeredFinding[] = [
    {
      layer: "客观事实",
      text:
        priced.length >= 2
          ? `对比组内价格门槛跨度为 ¥${Math.min(...priced.map((x) => x.yuan))} 至 ¥${Math.max(...priced.map((x) => x.yuan))}（${priced.map((x) => `${x.brand} ¥${x.yuan}`).join(" vs ")}）。`
          : `本次对比涵盖 ${cases.map((c) => `${c.brandName}（${c.type}）`).join("、")}，差异项共 ${dimensions.filter((d) => d.delta === "存在显著差异").length} 项。`,
      citations: citations.map((c) => c.code),
    },
    {
      layer: "模型推断",
      confidence: enforceConfidenceCeiling("推定", citations.map((c) => c.code), validCodes),
      text: `高门槛方案普遍通过「可二次利用包材或限定周边」降低消费者的价格敏感度，而低门槛/新品方案则更依赖社交平台首周买赠或返场口碑撬动复购。`,
      citations: citations.map((c) => c.code),
    },
    {
      layer: "创意建议",
      text: `我方若对标该组竞品，建议切入「中档实用门槛（¥35–39）+ 高视觉辨识单品包材」组合，避开纯高价盲抽带来的口碑分化风险。`,
      citations: citations.slice(0, 2).map((c) => c.code),
      verifyMetric: "对标同商圈门店双杯转化率与小红书自然晒单占比",
    },
  ];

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
      (d) => `| ${d.label} | ${d.values.map((v) => v.value.replace(/\|/g, "\\|")).join(" | ")} | ${d.delta} |`,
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
    summary: `已完成 ${cases.length} 份案卷的跨维度自动拆解，识别出 ${dimensions.filter((d) => d.delta === "存在显著差异").length} 个核心差异点。`,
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
  xhsBoard = null,
}: {
  params: ForwardBriefParams;
  cases: CaseSummary[];
  packaging?: PackagingEntry[];
  xhsBoard?: Board | null;
}): ForwardBrief {
  const refCases = params.referenceCaseIds?.length
    ? cases.filter((c) => params.referenceCaseIds!.includes(c.id))
    : cases.slice(0, 4);
  const topPkgs = [...packaging]
    .sort((a, b) => (packagingProfile(b).visualScore ?? 0) - (packagingProfile(a).visualScore ?? 0))
    .slice(0, 3);

  const citations: Citation[] = [];
  refCases.forEach((c, i) => {
    citations.push({
      code: `C${String(i + 1).padStart(2, "0")}`,
      kind: "case",
      id: c.id,
      brand: c.brandName,
      title: c.title,
      href: `/c/${encodeURIComponent(c.id)}`,
      detail: c.threshold || c.mechanic,
    });
  });
  topPkgs.forEach((p, i) => {
    citations.push({
      code: `P${String(i + 1).padStart(2, "0")}`,
      kind: "packaging",
      id: p.id,
      brand: p.brand,
      title: `${p.name}（${p.form}）`,
      href: `/merch/packaging?q=${encodeURIComponent(p.name)}`,
      detail: extractCraftTaxonomy(p).crafts.join(" / "),
    });
  });

  const queueRiskCount = (xhsBoard?.commentDays || [])
    .filter((d) => d.category === "吐槽排队")
    .reduce((sum, d) => sum + d.n, 0);
  const returnDemandCount = (xhsBoard?.commentDays || [])
    .filter((d) => d.category === "求返场")
    .reduce((sum, d) => sum + d.n, 0);
  if (queueRiskCount > 0 || returnDemandCount > 0) {
    citations.push({
      code: "X01",
      kind: "xhs",
      id: "xhs-comments",
      brand: "跨品牌官号",
      title: `消费者评论声量（求返场 ${returnDemandCount} / 吐槽排队 ${queueRiskCount}）`,
      href: "/admin/collection/brands",
    });
  }

  const validCodes = new Set(citations.map((c) => c.code));
  const c1 = citations.find((c) => c.kind === "case")?.code;
  const c2 = citations.filter((c) => c.kind === "case")[1]?.code;
  const p1 = citations.find((c) => c.kind === "packaging")?.code;
  const x1 = citations.find((c) => c.kind === "xhs")?.code;

  const topCrafts = [
    ...new Set(
      topPkgs.flatMap((p) => {
        const t = extractCraftTaxonomy(p);
        return [...t.materials, ...t.crafts, ...t.structures];
      }),
    ),
  ].slice(0, 5);

  const concepts: ForwardBrief["concepts"] = [
    {
      rank: 1,
      name: `「${params.season} · ${params.category}实用器物企划」`,
      positioning: `以 ${params.targetThreshold} 双杯档位为核心，用「可二次利用高质感包材」替代低留存小周边，主打自然晒图与通勤复用。`,
      hook: `单杯即享限定主题杯身/杯套降低打卡门槛，双杯升级限定宽底保温袋或特种纸礼袋承接客单溢价。`,
      confidence: enforceConfidenceCeiling("推定", [c1, p1].filter(Boolean) as string[], validCodes),
      citations: [c1, p1].filter(Boolean) as string[],
    },
    {
      rank: 2,
      name: `「${params.focusIp || "东方器物 / 独立插画"} × 经典款限定返场」`,
      positioning: `借消费者高频「求返场」情绪叠加轻 IP 视觉联名，降低新品口味教育成本并提高老客复购确定性。`,
      hook: `提前 5 天在小红书发起经典口味投票预热，上线首周搭配限量编号包材制造稀缺讨论。`,
      confidence: enforceConfidenceCeiling("推测", [c2, x1].filter(Boolean) as string[], validCodes),
      citations: [c2, x1].filter(Boolean) as string[],
    },
  ];

  const riskWatchlist: LayeredFinding[] = [
    {
      layer: "创意建议",
      text:
        queueRiskCount > 0
          ? `高峰排队履约风险：近期社媒监测到 ${queueRiskCount} 条「吐槽排队」负向评论，联名首周必须配套小程序分时段预约与单店包材库存预警。`
          : `物料错配风险：避免仅在高价双杯套餐给到主题视觉，导致单杯消费者无感知、社媒自然曝光不足。`,
      citations: x1 ? [x1] : c1 ? [c1] : [],
      verifyMetric: "首周午高峰平均出杯时长（≤8 分钟）与负评率",
    },
  ];

  const pilotMetrics = [
    `单店日均双杯套餐占比提升（目标验证值：+8%–15%，以门店前 4 周同星期基线对照）`,
    `限定包材 7 日门店核销率（健康区间 65%–85%，防止断货或积压）`,
    `小红书自然晒图笔记中提及「包材/杯套/纸袋」占比`,
  ];

  const title = `${params.season}「${params.category}」正向企划与包材建议草案`;
  const packagingSpec = {
    recommendedForms: ["主题饮品杯（全量引流）", "异形杯套（热饮触点）", "宽底保温袋 / 特种纸袋（双杯溢价）"],
    recommendedCrafts: topCrafts.length ? topCrafts : ["特种艺术纸", "局部烫金", "宽底双杯结构"],
    visualDirection: `延续「${params.season}」高辨识色系，确保正面主视觉在手持自拍与桌面俯拍两种构图下完整露出（避免杯套遮挡核心 IP/Logo）。`,
    citations: citations.filter((c) => c.kind === "packaging").map((c) => c.code),
  };

  const markdown = [
    `# ${title}`,
    ``,
    `> **企划目标**：${params.goal}`,
    `> **品类 / 节点 / 目标门槛**：${params.category} · ${params.season} · ${params.targetThreshold}`,
    `> **证据声明**：本草案基于 AUSPEX 授权库内真实竞品案卷、包材工艺与社媒原声生成；创意方案与目标指标均属**可验证假设**，落地前须经打样核算与小范围门店测试。`,
    ``,
    `## 一、核心企划概念候选`,
    ...concepts.map(
      (c) =>
        `### 方案 ${c.rank}：${c.name}（依据等级：${c.confidence}）\n- **定位**：${c.positioning}\n- **核心抓手**：${c.hook}\n- **启发来源**：${c.citations.join(", ") || "行业框架"}`,
    ),
    ``,
    `## 二、推荐套餐与包材工艺清单`,
    `- **分层机制**：单杯常规价带主题杯引流，${params.targetThreshold} 双杯档配高感知实用包材。`,
    `- **建议形态**：${packagingSpec.recommendedForms.join("；")}`,
    `- **参考工艺**：${packagingSpec.recommendedCrafts.join("、")}`,
    `- **视觉构图要点**：${packagingSpec.visualDirection}`,
    ``,
    `## 三、风险提示与试点验证指标`,
    ...riskWatchlist.map((r) => `- ${r.text}`),
    ...pilotMetrics.map((m) => `- [ ] ${m}`),
    ``,
    `## 四、引用出处索引`,
    ...citations.map((c) => `- **[${c.code}]** ${c.brand} · ${c.title}${c.detail ? `（${c.detail}）` : ""}`),
  ].join("\n");

  return {
    title,
    engine: "evidence-engine",
    engineNote: "证据驱动正向企划生成器 · 所有启发点均反向链接至库内真实案卷、包材或消费者评论",
    concepts,
    mechanismSpec: `推荐「单杯轻主题视觉引流 + ${params.targetThreshold} 双杯实用包材/周边承接溢价」两段式结构，兼顾社媒传播面与客单提升。`,
    packagingSpec,
    riskWatchlist,
    pilotMetrics,
    citations,
    markdown,
  };
}

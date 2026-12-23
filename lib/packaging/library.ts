import spec from "./spec.json" with { type: "json" };
import type { MerchItem, MerchPicture } from "../../app/merch/viewer";
import { brands as brandCatalog, mentionsBrand } from "../collection/config.ts";
import { dominantColors, type ColorSwatch } from "./color.ts";

export type Rating = {
  visual: number[];
  style: string;
  secondaryStyle?: string;
  palette?: number[];
};
export type Photo = {
  id: string;
  caption: string;
  credit: string;
  group: boolean;
  rating?: Rating;
  archive?: string;
};
export type Entry = {
  id: string;
  project: string;
  brand: string;
  title: string;
  name: string;
  form: string;
  date: string;
  entity: string;
  details: string;
  access: string;
  urls: string[];
  photos: Photo[];
  origin: "主题包材" | "周边款" | "案卷";
  linked: boolean;
};

export const families = [
  "纸袋",
  "杯套",
  "饮品杯",
  "手提袋",
  "保温袋",
  "杯贴",
  "杯盖",
  "包装盒",
  "其他",
];
export function family(form: string) {
  if (/包装盒|礼盒/.test(form)) return "包装盒";
  return families.includes(form) ? form : "其他";
}
export const isPackaging = (item: MerchItem) =>
  item.kind === "主题包材" || spec.forms.includes(item.form);
export const photoKey = (r: Pick<MerchItem, "caseId" | "brand">) =>
  JSON.stringify([r.brand, r.caseId]);
export function directPhoto(p: MerchPicture, r: MerchItem) {
  return (
    p.brand === r.brand &&
    p.caseId === r.caseId &&
    (!p.archiveCaseId || !r.archiveCaseId || p.archiveCaseId === r.archiveCaseId) &&
    p.itemNames.includes(r.name)
  );
}
export function imagePath(p: Photo, thumb = false) {
  if (p.archive)
    return (
      "/api/archive/cases/" +
      encodeURIComponent(p.archive) +
      "/evidence/" +
      encodeURIComponent(p.id) +
      (thumb ? "?thumbnail=1" : "")
    );
  return "/api/merch/photo/" + encodeURIComponent(p.id) + (thumb ? "?size=thumb" : "");
}

/** Legacy 0-100 score retained for backward compatibility with existing tests & APIs. */
export function parts(r: Entry, p = r.photos[0]) {
  if (!p?.rating || p.archive) return null;
  const [focus, identity, layout] = p.rating.visual;
  return [
    Math.round(focus * 0.3),
    Math.round(identity * 0.3),
    Math.round(layout * 0.2),
    (r.urls.length ? 10 : 0) + (r.details ? 5 : 0) + (p.group ? 0 : 5),
  ];
}
export function score(r: Entry, p = r.photos[0]) {
  return parts(r, p)?.reduce((a, b) => a + b, 0) ?? null;
}

export type CraftTaxonomy = {
  materials: string[];
  crafts: string[];
  structures: string[];
  season: string;
};

const MATERIAL_RULES: [string, RegExp][] = [
  ["特种艺术纸", /特种纸|艺术纸/],
  ["牛皮纸", /牛皮纸/],
  ["白卡纸", /白卡纸/],
  ["磨砂PP", /磨砂PP|PP磨砂/i],
  ["高透PET", /高透PET|PET高透/i],
  ["双层纸杯", /中空纸杯|双层.*纸杯|隔热纸杯|波纹纸杯/],
  ["覆铝保温", /覆铝|保温铝膜/],
  ["无纺布", /无纺布/],
  ["PVC", /PVC/i],
  ["帆布", /帆布/],
  ["毛毡", /毛毡/],
  ["再生纸", /再生纸/],
  ["瓦楞纸", /瓦楞纸/],
];

const CRAFT_RULES: [string, RegExp][] = [
  ["烫金/烫银", /烫金|烫哑金|哑金烫印|烫银|红金烫/],
  ["击凸/压纹", /击凸|压纹|浮雕/],
  ["局部UV", /局部UV/i],
  ["模切异形", /模切|异形|镂空|窗花/],
  ["丝印/网点", /丝印|网点印刷/],
  ["镭射覆膜", /镭射覆膜/],
  ["植绒/毛绒", /植绒|毛绒/],
  ["逆向磨砂", /逆向磨砂/],
];

const STRUCTURE_RULES: [string, RegExp][] = [
  ["宽底双杯", /宽底|双杯袋|双杯保温/],
  ["立体杯盖", /立体.*杯盖|熊耳杯盖|防漏扣/],
  ["异形杯套", /异形.*杯套|镂空.*杯套/],
  ["礼盒结构", /天地盖|磁吸翻盖|礼盒/],
  ["可二次利用", /二次利用|可复用/],
];

export function extractCraftTaxonomy(
  r: Pick<Entry, "name" | "form" | "title" | "details" | "date">,
): CraftTaxonomy {
  const blob = [r.name, r.form, r.title, r.details].filter(Boolean).join(" ");
  const pick = (rules: [string, RegExp][]) =>
    rules.filter(([, re]) => re.test(blob)).map(([label]) => label);
  const monthMatch = r.date.match(/^\d{4}-(\d{2})/);
  const month = monthMatch ? Number(monthMatch[1]) : 0;
  let season = "常规/全年";
  if (/春节|新年|年货|新春|贺岁/.test(blob)) season = "春节/年货";
  else if (/圣诞|跨年|元旦/.test(blob)) season = "圣诞/跨年";
  else if (/冬至|暖冬|冬日|冬茶/.test(blob) || [11, 12, 1].includes(month)) season = "冬季限定";
  else if (/樱花|春日|春季|立春/.test(blob) || [3, 4, 5].includes(month)) season = "春季限定";
  else if (/夏日|夏季|冰杯|清凉/.test(blob) || [6, 7, 8].includes(month)) season = "夏季限定";
  else if (/中秋|桂花|秋日|秋季/.test(blob) || [9, 10].includes(month)) season = "秋季限定";

  return {
    materials: pick(MATERIAL_RULES),
    crafts: pick(CRAFT_RULES),
    structures: pick(STRUCTURE_RULES),
    season,
  };
}

export type PackagingProfile = {
  /** Pure visual reference index (0-100), completely decoupled from metadata completeness. */
  visualScore: number | null;
  tier: "S" | "A" | "B" | "C" | null;
  tierLabel: string;
  dimensions: Array<{ label: string; score: number; max: number }>;
  evidenceBadges: string[];
  styles: string[];
  colors: ColorSwatch[];
  taxonomy: CraftTaxonomy;
};

/** Decoupled 2-layer evaluation: separates visual reference quality from metadata completeness & craft tags. */
export function packagingProfile(r: Entry, p = r.photos[0]): PackagingProfile {
  const taxonomy = extractCraftTaxonomy(r);
  const evidenceBadges: string[] = [];
  if (p) evidenceBadges.push(p.group ? "项目合照" : "单品实拍");
  else evidenceBadges.push("暂无配图");
  if (r.details) evidenceBadges.push("有资料描述");
  if (r.urls.length) evidenceBadges.push("有原始出处");
  if (r.linked) evidenceBadges.push("已关联案卷");

  if (!p?.rating || p.archive) {
    return {
      visualScore: null,
      tier: null,
      tierLabel: p?.archive ? "项目配图 · 单品归属待核" : p ? "单品索引未就绪" : "待补单品图",
      dimensions: [],
      evidenceBadges,
      styles: [],
      colors: [],
      taxonomy,
    };
  }

  const [focus, identity, layout] = p.rating.visual;
  const visualScore = Math.round(focus * 0.35 + identity * 0.4 + layout * 0.25);
  const tier: "S" | "A" | "B" | "C" =
    visualScore >= 90 ? "S" : visualScore >= 80 ? "A" : visualScore >= 65 ? "B" : "C";
  const tierMap = {
    S: "S · 标杆参考图",
    A: "A · 优质参考图",
    B: "B · 常规参考图",
    C: "C · 仅作存档",
  };
  const styles = [p.rating.style, p.rating.secondaryStyle].filter((s): s is string =>
    Boolean(s && s.trim()),
  );
  return {
    visualScore,
    tier,
    tierLabel: tierMap[tier],
    dimensions: [
      { label: "画面可用性", score: focus, max: 100 },
      { label: "视觉记忆点", score: identity, max: 100 },
      { label: "色彩版式秩序", score: layout, max: 100 },
    ],
    evidenceBadges,
    styles,
    colors: dominantColors(p.rating.palette),
    taxonomy,
  };
}

export function formatPackagingDate(date: string) {
  if (!date) return "日期待核";
  if (/^\d{4}-00$/.test(date)) return `${date.slice(0, 4)}年`;
  return date.replace(/-/g, ".");
}

export function mergeRows(rows: Entry[], extra: Entry[], visible: Set<string>) {
  const result = rows.map((r) => ({ ...r, linked: visible.has(r.project) }));
  const known = new Map<string, Entry[]>();
  for (const r of result) {
    const key = JSON.stringify([r.project, family(r.form)]);
    const match = known.get(key) ?? [];
    match.push(r);
    known.set(key, match);
  }
  for (const r of extra) {
    const match = known.get(JSON.stringify([r.project, family(r.form)]));
    if (!match) {
      result.push(r);
      continue;
    }
    for (const row of match) {
      if (!row.photos.length) row.photos = r.photos;
      if (!row.details) row.details = r.details;
      row.urls = [...new Set([...row.urls, ...r.urls])];
    }
  }
  return result;
}

const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

const QUERY_SYNONYMS: [RegExp, string][] = [
  [/咖啡杯|冰杯|塑料杯|纸杯|果茶杯/u, "饮品杯"],
  [/外卖袋|打包袋|无纺布袋|手拎袋|环保袋|帆布袋/u, "手提袋"],
  [/礼盒|茶礼盒|打包盒/u, "包装盒"],
  [/保冷袋/u, "保温袋"],
];

export function matches(r: Entry, q: string) {
  const tax = extractCraftTaxonomy(r);
  const text = normalize(
    [
      r.brand,
      r.title,
      r.name,
      r.entity,
      r.form,
      family(r.form),
      r.date,
      r.details,
      r.access,
      ...tax.materials,
      ...tax.crafts,
      ...tax.structures,
      tax.season,
      ...r.photos.map((p) => p.caption),
    ].join(" "),
  );
  return q
    .trim()
    .split(/\s+/u)
    .every((w) => text.includes(normalize(w)));
}

function uniqueBrands(query: string, rows: Entry[]) {
  const known = brandCatalog.filter((b) => mentionsBrand(query, b.id)).map((b) => b.name);
  const custom = [...new Set(rows.map((r) => r.brand))].filter(
    (n) => !brandCatalog.some((b) => b.name === n) && normalize(query).includes(normalize(n)),
  );
  return [...known, ...custom];
}

export type Hit = { id: string; value: number };
export function ranked(rows: Entry[], query: string, hits: Hit[] | null, sort: string) {
  const sim = new Map(hits?.map((h) => [h.id, h.value]));
  const q = normalize(query);
  const brands = uniqueBrands(query, rows);
  const explicitTypes = families.slice(0, -1).filter((t) => q.includes(t));
  const synonymTypes = QUERY_SYNONYMS.filter(([re]) => re.test(query)).map(([, t]) => t);
  const types = [...new Set([...explicitTypes, ...synonymTypes])];
  const year = q.match(/20\d\d/)?.[0];
  const data = rows.flatMap((row) => {
    const exact = matches(row, query);
    if (!exact && !hits) return [];
    if (
      hits &&
      ((brands.length && !brands.includes(row.brand)) ||
        (types.length && !types.includes(family(row.form))) ||
        (year && !row.date.startsWith(year)))
    )
      return [];
    const best = hits
      ? row.photos.reduce(
          (a, p) => (!p.archive && (sim.get(p.id) ?? -2) > (sim.get(a?.id ?? "") ?? -2) ? p : a),
          undefined as Photo | undefined,
        )
      : undefined;
    const similarity = best ? sim.get(best.id) : undefined;
    if (!exact && similarity === undefined) return [];
    const r =
      best && best !== row.photos[0]
        ? { ...row, photos: [best, ...row.photos.filter((p) => p !== best)] }
        : row;
    return [
      { row: r, exact, value: similarity ?? -2, grade: packagingProfile(r).visualScore ?? -1 },
    ];
  });
  const top = data.reduce((max, h) => Math.max(max, h.value), -2);
  return data
    .filter((h) => h.exact || h.value >= top - 0.055)
    .sort((a, b) => {
      const time = b.row.date.localeCompare(a.row.date);
      if (sort === "date") return time || b.grade - a.grade;
      if (sort === "score") return b.grade - a.grade || time;
      if (hits)
        return Number(b.exact) - Number(a.exact) || b.value - a.value || b.grade - a.grade || time;
      return (
        Number(!!b.row.photos.length) - Number(!!a.row.photos.length) || time || b.grade - a.grade
      );
    });
}

/** Keep a saved reference stable when a different search changes the cover. */
export function pinPhoto(row: Entry | undefined, id?: string) {
  const selected = id && row?.photos.find((p) => p.id === id);
  if (!row || !selected || selected === row.photos[0]) return row;
  return { ...row, photos: [selected, ...row.photos.filter((p) => p !== selected)] };
}
export function buildMoodboardBrief(
  boardName: string,
  items: Entry[],
  notes: Record<string, string>,
) {
  const lines = [
    `# 包材设计参考 Brief · ${boardName}`,
    ``,
    `> 生成时间：${new Date().toISOString().slice(0, 10)} · 共收录 ${items.length} 件参考包材`,
    `> 说明：以下视觉分档仅用于挑选参考图，不直接等同于商业表现或成本可行性；建议由包装设计与供应链联合核样。`,
    ``,
    `## 一、参考清单与工艺拆解`,
    ``,
  ];
  for (const [i, item] of items.entries()) {
    const prof = packagingProfile(item);
    const crafts = [
      ...prof.taxonomy.materials,
      ...prof.taxonomy.crafts,
      ...prof.taxonomy.structures,
    ];
    lines.push(
      `### ${String(i + 1).padStart(2, "0")}. ${item.brand} · ${item.name}（${item.form}）`,
      `- **所属项目**：${item.title}（${formatPackagingDate(item.date)}）`,
      ...(item.photos[0] ? [`- **参考图编号**：${item.photos[0].id}`] : []),
      `- **参考分档**：${prof.tierLabel}${prof.visualScore !== null ? `（视觉参考 ${prof.visualScore}）` : ""}`,
      `- **视觉风格与色系**：${prof.styles.join(" / ") || "待标注"}${prof.colors.length ? ` · 主色：${prof.colors.map((c) => c.label).join("、")}` : ""}`,
      `- **材质与工艺线索（打样前核实）**：${crafts.join("、") || "详见原描述"}`,
      `- **获取门槛**：${item.access || "未记录"}`,
      `- **原始描述**：${item.details || "暂无"}`,
      ...(notes[item.id]?.trim() ? [`- **设计师批注**：${notes[item.id].trim()}`] : []),
      ...(item.urls[0] ? [`- **来源链接**：${item.urls[0]}`] : []),
      ``,
    );
  }
  const allCrafts = new Map<string, number>();
  for (const item of items) {
    const t = extractCraftTaxonomy(item);
    for (const tag of [...t.materials, ...t.crafts, ...t.structures]) {
      allCrafts.set(tag, (allCrafts.get(tag) || 0) + 1);
    }
  }
  const topCrafts = [...allCrafts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `${k}（${v}件）`);
  lines.push(
    `## 二、打样与供应链核对 Checklist（建议项）`,
    `- **高频共性工艺**：${topCrafts.join("、") || "待人工归纳"}`,
    `- [ ] 核对单件起订量（MOQ）与单杯/单袋边际包材成本`,
    `- [ ] 核对冷热饮耐受性（冷饮防凝露不翘边 / 热饮隔热防烫）`,
    `- [ ] 核对门店打包动线与外卖双杯稳固度`,
    `- [ ] 核对小红书自然晒图视角（正面主视觉在手持/桌面角度的完整露出）`,
  );
  return lines.join("\n");
}

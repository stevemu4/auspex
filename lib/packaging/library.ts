import type { MerchItem, MerchPicture } from "../../app/merch/viewer";
import { brands as brandCatalog, mentionsBrand } from "../collection/config.ts";
export type Rating = { visual: number[]; style: string };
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
  item.kind === "主题包材" || ["纸袋", "杯套", "饮品杯", "杯盖", "保温袋"].includes(item.form);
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
export function mergeRows(rows: Entry[], extra: Entry[], visible: Set<string>) {
  const result = rows.map((r) => ({ ...r, linked: visible.has(r.project) }));
  const known = new Map<string, Entry[]>();
  for (const r of result) {
    const key = JSON.stringify([r.project, r.form]);
    const match = known.get(key) ?? [];
    match.push(r);
    known.set(key, match);
  }
  for (const r of extra) {
    const match = known.get(JSON.stringify([r.project, r.form]));
    if (!match) {
      result.push(r);
      continue;
    }
    for (const row of match) {
      if (!row.photos.length) row.photos = r.photos;
      if (!row.details) row.details = r.details;
    }
  }
  return result;
}
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
export function matches(r: Entry, q: string) {
  const text = normalize(
    [
      r.brand,
      r.title,
      r.name,
      r.entity,
      r.form,
      r.date,
      r.details,
      r.access,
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
  const types = families.slice(0, -1).filter((t) => q.includes(t));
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
    return [{ row: r, exact, value: similarity ?? -2, grade: score(r) ?? -1 }];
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

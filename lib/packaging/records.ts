import type { CaseRecord } from "../archive/domain.ts";
import type { SharedArchiveRepository } from "../archive/sharing.ts";
import { activityContent, activityTimeKey } from "../archive/activity-view.ts";
import { safeId } from "../archive/repository.ts";
import { brandFor, inactiveBrand } from "../collection/config.ts";
import type { MerchItem, MerchPicture } from "../../app/merch/viewer";
import { merchCaseId } from "../merch/scope.ts";
import {
  isPackaging,
  directPhoto,
  photoKey,
  packagingProfile,
  type Rating,
  type Entry,
  type Photo,
} from "./library.ts";
export function links(list: readonly (string | undefined)[]) {
  return [
    ...new Set(list.filter((v): v is string => !!v && /^https?:\/\//i.test(v) && URL.canParse(v))),
  ];
}
export function catalogEntries(
  rows: readonly MerchItem[],
  photos: readonly MerchPicture[],
  ratings: (id: string) => Rating | undefined,
) {
  const groups = new Map<string, MerchPicture[]>();
  for (const p of photos) {
    const key = photoKey(p);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  return rows.filter(isPackaging).map((r): Entry => {
    const pictures = (groups.get(photoKey(r)) || [])
      .filter((p) => directPhoto(p, r))
      .map(
        (p): Photo => ({
          id: p.id,
          caption: p.caption,
          credit: p.credit,
          group: p.itemNames.length > 1,
          rating: ratings(p.id),
        }),
      );
    const row: Entry = {
      id: r.rowId,
      project: merchCaseId(r),
      brand: brandFor(r.brand)?.name ?? r.brand,
      title: r.title,
      name: r.name,
      form: r.form,
      date: r.date || (r.month ? r.year + "-" + String(r.month).padStart(2, "0") : String(r.year)),
      entity: r.entity,
      details: r.evidenceText,
      access: [r.access, r.channel].filter(Boolean).join(" · "),
      urls: links(r.evidenceUrls),
      photos: pictures,
      origin: r.kind === "主题包材" ? "主题包材" : "周边款",
      linked: false,
    };
    pictures.sort(
      (a, b) =>
        (packagingProfile(row, b).visualScore ?? -1) - (packagingProfile(row, a).visualScore ?? -1),
    );
    return row;
  });
}
const forms: [string, RegExp][] = [
  ["纸袋", /纸袋|手提纸袋|牛皮纸袋/],
  ["杯套", /杯套|杯袖|杯围/],
  [
    "饮品杯",
    /饮品杯|杯身|纸杯|塑料杯|咖啡杯|冰杯|限定杯(?!套|盖|贴)|联名杯(?!套|盖|贴)|主题杯(?!套|盖|贴)/,
  ],
  ["保温袋", /保温袋|保冷袋/],
  ["手提袋", /手提袋|外带袋|外卖袋|打包袋|无纺布袋|手拎袋|环保袋|帆布袋/],
  ["杯盖", /杯盖/],
  ["杯贴", /杯贴|封口贴/],
  ["包装盒", /包装盒|打包盒|礼盒包装|(?<!单)礼盒/],
  ["饮品瓶", /饮品瓶|瓶身/],
  ["吸管包装", /吸管包装|吸管套/],
];
function hasEvidence(part: string) {
  return (
    !!part.trim() &&
    !/未(?:提及|披露|提供|公布|确认|包含|见|收录|找到|知|说明)|没有|不含|(?:^|[:：])\s*(?:暂)?无(?!纺布)|待核|不详|不提供|^(?:-|—|暂无|无|N\/A)$/i.test(
      part.trim(),
    )
  );
}
function categories(text: string) {
  const out = new Set<string>();
  for (const part of text.split(/[，、。；;\n/]/)) {
    if (!hasEvidence(part)) continue;
    for (const [name, re] of forms) if (re.test(part)) out.add(name);
  }
  return [...out];
}
export function fromCase(c: CaseRecord): Entry[] {
  const f = activityContent(c);
  const pics = c.evidence.filter((e) => e.kind === "image" && e.imageGroup === "包材" && e.blobKey);
  const text = [f.packaging.text, f.merch.text, f.materialNote.text, ...(c.merch || [])]
    .filter(Boolean)
    .join("；");
  const types = categories(text);
  if (!types.length && (pics.length || hasEvidence(f.packaging.text || ""))) types.push("主题包装");
  return types.map((form) => ({
    id: "case:" + c.id + ":" + form,
    project: c.id,
    brand: brandFor(c.brandName)?.name ?? c.brandName,
    title: c.title,
    name: form === "主题包装" ? "项目包材" : form,
    form,
    date: activityTimeKey(c),
    entity: c.ip?.name || "",
    details: (f.packaging.text || text).slice(0, 440),
    access: f.threshold.text.slice(0, 150),
    urls: links(
      c.evidence
        .filter((e) =>
          [
            ...f.packaging.evidenceIds,
            ...f.merch.evidenceIds,
            ...f.materialNote.evidenceIds,
          ].includes(e.id),
        )
        .map((e) => e.url),
    ),
    origin: "案卷",
    linked: true,
    photos: pics.map((p) => ({
      archive: c.id,
      id: p.id,
      caption: p.caption || "案卷包材配图",
      credit: p.source,
      group: true,
    })),
  }));
}
// Cache only a small derived projection of immutable versions. Re-read grants on each request.
const cache = new Map<string, Entry[]>();
export async function archiveEntries(
  repo: SharedArchiveRepository,
  snapshot?: Awaited<ReturnType<SharedArchiveRepository["list"]>>,
) {
  const allowed = snapshot ?? (await repo.list());
  const rows: Entry[] = [];
  const ids: string[] = [];
  const todo: { key: string; cacheKey: string; id: string; version: number }[] = [];
  const ns = repo.store.cacheNamespace;
  for (const c of allowed) {
    if (!Number.isSafeInteger(c.version) || c.version < 1 || inactiveBrand(c.brandName)) continue;
    const key =
      repo.root +
      "cases/" +
      safeId(c.id) +
      "/versions/" +
      String(c.version).padStart(10, "0") +
      ".json";
    const cacheKey = JSON.stringify([ns, key]);
    const hit = ns ? cache.get(cacheKey) : undefined;
    if (hit) {
      rows.push(...hit);
      ids.push(c.id);
    } else todo.push({ key, cacheKey, id: c.id, version: c.version });
  }
  let missing = 0;
  const batch = repo.store.getMany ? 32 : 6;
  for (let i = 0; i < todo.length; i += batch) {
    const chunk = todo.slice(i, i + batch);
    const values = repo.store.getMany
      ? await repo.store.getMany<CaseRecord>(chunk.map((k) => k.key))
      : await Promise.all(chunk.map((k) => repo.readableCase(k.id)));
    for (const [j, { id, version, cacheKey }] of chunk.entries()) {
      const c = values[j];
      if (
        !c ||
        c.id !== id ||
        c.version !== version ||
        c.ownerId !== repo.ownerId ||
        inactiveBrand(c.brandName)
      ) {
        missing++;
        continue;
      }
      const entries = fromCase(c);
      if (ns) {
        if (cache.size >= 2000) cache.delete(cache.keys().next().value!);
        cache.set(cacheKey, entries);
      }
      rows.push(...entries);
      ids.push(id);
    }
  }
  return { rows, ids, missing };
}

import seeds from "./source-seeds.json" with { type: "json" };
import { brands, mentionsBrand } from "./config.ts";
import { CollectionStore, type SourceStatus } from "./state.ts";
import { fetchPublicAsset } from "../image-pipeline/public-asset.ts";
import { canonicalUrl, htmlText, type SearchResult } from "./providers.ts";
export type Source = {
  id: string;
  name: string;
  kind: "search" | "external" | "mp_account" | "rss";
  brand: string;
  enabled: boolean;
  ghid?: string;
  profileId?: string;
  url?: string;
};
export function defaults(): Source[] {
  return [
    ...brands.map((b) => ({
      id: "search-" + b.id,
      name: b.name + " · 新闻检索",
      kind: "search" as const,
      brand: b.id,
      enabled: true,
    })),
    ...seeds.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind as Source["kind"],
      brand: s.owner_entity_id || "",
      enabled: s.kind === "rss",
      url: "feedUrl" in s.config ? s.config.feedUrl : undefined,
    })),
  ];
}
export async function sources(state: CollectionStore) {
  const edits = await state.list<Source>("sources");
  const health = await state.list<SourceStatus>("source-status");
  return defaults().map((s) => ({
    ...s,
    ...edits.find((e) => e.id === s.id),
    health: health.find((h) => h.id === s.id),
  }));
}
export async function saveSource(state: CollectionStore, input: Source) {
  const base = defaults().find((s) => s.id === input.id);
  if (!base || typeof input.enabled !== "boolean") throw Error("INVALID_FIELDS");
  if (base.kind === "search") throw Error("INVALID_FIELDS");
  if (base.kind === "external" && input.enabled && !/^[a-f0-9]{24}$/.test(input.profileId || ""))
    throw Error("INVALID_FIELDS");
  if (
    base.kind === "mp_account" &&
    input.enabled &&
    !/^gh_[a-zA-Z0-9]{5,60}$/.test(input.ghid || "")
  )
    throw Error("INVALID_FIELDS");
  const old = await state.read<Source>("sources/" + base.id);
  return state.save(
    "sources/" + base.id,
    {
      ...base,
      enabled: input.enabled,
      ghid: input.ghid?.slice(0, 80),
      profileId: input.profileId?.slice(0, 24),
    },
    old?.version || 0,
  );
}
export function parseFeed(xml: string): SearchResult[] {
  return [...xml.matchAll(/<(?:entry|item)\b[^>]*>([\s\S]*?)<\/(?:entry|item)>/gi)]
    .slice(0, 5)
    .flatMap(([, body]) => {
      const tag = (n: string) =>
        body.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)<\\/${n}>`, "i"))?.[1] || "";
      try {
        const url = canonicalUrl(
          body.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] || tag("link"),
        );
        const stamp = tag("published") || tag("updated") || tag("pubDate");
        return [
          {
            url,
            title: htmlText(tag("title")),
            body: htmlText(tag("summary") || tag("description")),
            images: [],
            publishedAt: Number.isFinite(Date.parse(stamp)) ? new Date(stamp).toISOString() : null,
            fullText: false,
          },
        ];
      } catch {
        return [];
      }
    });
}
export async function sourceFetch(source: Source): Promise<SearchResult[]> {
  if (source.kind === "rss") {
    const r = await fetchPublicAsset(source.url!, false, true);
    const xml = r.bytes.toString("utf8");
    if (!/<(?:feed|rss|rdf:RDF)\b/i.test(xml)) throw Error("SOURCE_BLOCKED");
    return parseFeed(xml);
  }
  if (source.kind === "mp_account") {
    if (!process.env.DAJIALA_KEY || !source.ghid) throw Error("MP_NOT_CONFIGURED");
    const r = await fetch("https://www.dajiala.com/fbmain/monitor/v3/post_history", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ghid: source.ghid, key: process.env.DAJIALA_KEY, verifycode: "" }),
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) throw Error("MP_HTTP_" + r.status);
    const j = await r.json();
    if (j.code !== 0) throw Error("MP_PROVIDER_REJECTED");
    return (Array.isArray(j.data) ? j.data : [])
      .slice(0, 5)
      .flatMap(
        (p: {
          url: string;
          title: string;
          digest?: string;
          post_time: number;
          cover_url?: string;
        }) => {
          try {
            const t = p.title + " " + (p.digest || ""),
              brand = source.brand || brands.find((b) => mentionsBrand(t, b.id))?.id;
            if (!brand) return [];
            return [
              {
                url: canonicalUrl(p.url),
                title: p.title,
                body: p.digest || "",
                images: p.cover_url ? [p.cover_url] : [],
                publishedAt: new Date(p.post_time * 1000).toISOString(),
                fullText: false,
                brand,
              },
            ];
          } catch {
            return [];
          }
        },
      );
  }
  return [];
}

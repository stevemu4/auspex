import { companyDb } from "../../shared/company-postgres.ts";
import { counted } from "../archive/telemetry.ts";
import { collectionCounts } from "./counts.ts";
import { pageItems } from "./pagination.ts";
import type { CollectionStore, NewsItem } from "./state.ts";

type Query = (sql: string, args: string[]) => Promise<Record<string, unknown>[]>;
type Meta = Pick<NewsItem, "id" | "capturedAt" | "status" | "imageState"> & {
  object_key: string;
  verification?: Pick<NonNullable<NewsItem["verification"]>, "state">;
};
type Snapshot = {
  manifest: string;
  index: Map<string, Meta>;
  items: Meta[];
  counts: ReturnType<typeof collectionCounts>;
};
const namespace = "company_stage";
const execute: Query = async (sql, args) => companyDb().unsafe(sql, args);
const heads = `SELECT string_agg(object_key,chr(10) ORDER BY head_key COLLATE "C") AS manifest
 FROM public.auspex_object_heads WHERE namespace=$1 AND head_key COLLATE "C">=$2 AND head_key COLLATE "C"<$2 || chr(127)`;
const fromKeys = ` FROM json_array_elements_text($2::text::json) k
 JOIN public.auspex_objects o ON o.namespace=$1 AND o.object_key=k.value`;
const fields = `SELECT o.object_key,v.id,v."capturedAt",v.status,v."imageState",v.verification->>'state' AS state,
 CASE WHEN v.id IS NULL THEN o.payload END AS legacy`;
// PostgreSQL json stores escaped NULs, but json_to_record cannot decode them
// even in unselected body fields. Only those rows need client-side projection.
const projection = ` LEFT JOIN LATERAL json_to_record(
 CASE WHEN strpos(o.payload::text,chr(92)||'u0000')>0 THEN NULL ELSE o.payload END) AS v(id text,"capturedAt" text,status text,"imageState" text,verification json) ON true`;
const metadata = fields + fromKeys + projection;
const initial =
  fields +
  ` FROM public.auspex_object_heads h LEFT JOIN public.auspex_objects o USING(namespace,object_key)` +
  projection +
  ` WHERE h.namespace=$1 AND h.head_key COLLATE "C">=$2 AND h.head_key COLLATE "C"<$2 || chr(127) ORDER BY h.head_key COLLATE "C"`;
// One authoritative head snapshot per read. Immutable versions can be loaded later.
// Cache only projections, never the material body, across up to three owner scopes.
export function companyReader(query: Query) {
  const cache = new Map<string, Snapshot>();
  async function snapshot(prefix: string) {
    const prev = cache.get(prefix);
    let initialRows: Record<string, unknown>[] | undefined;
    let manifest: string;
    let keys: string[];
    if (!prev) {
      initialRows = await counted("rpc", "collectionMetadata", prefix, () =>
        query(initial, [namespace, prefix]),
      );
      keys = initialRows.map((r) => String(r.object_key));
      manifest = keys.join("\n");
    } else {
      const [row] = await counted("rpc", "collectionHeads", prefix, () =>
        query(heads, [namespace, prefix]),
      );
      if (!row || (row.manifest !== null && typeof row.manifest !== "string"))
        throw Error("DATABASE_RESPONSE_INVALID");
      manifest = row.manifest ?? "";
      if (prev.manifest === manifest) return prev;
      keys = manifest ? manifest.split("\n") : [];
    }
    if (
      keys.some(
        (k) => !k.startsWith(prefix) || !/^[-\w]+\/\d{10}\.json$/.test(k.slice(prefix.length)),
      )
    )
      throw Error("DATABASE_RESPONSE_INVALID");
    const added = prev ? keys.filter((k) => !prev.index.has(k)) : keys;
    const index = new Map<string, Meta>();
    if (added.length) {
      const rows =
        initialRows ??
        (await counted("rpc", "collectionMetadata", prefix, () =>
          query(metadata, [namespace, JSON.stringify(added)]),
        ));
      for (const r of rows) {
        const legacy = r.legacy as NewsItem | null | undefined;
        const { id, capturedAt, status, imageState } = legacy ?? r;
        const state = legacy ? legacy.verification?.state : r.state;
        if (
          typeof r.object_key !== "string" ||
          typeof id !== "string" ||
          typeof capturedAt !== "string" ||
          typeof status !== "string"
        )
          throw Error("DATABASE_RESPONSE_INVALID");
        index.set(r.object_key, {
          object_key: r.object_key,
          id,
          capturedAt,
          status,
          imageState,
          verification: state ? { state } : undefined,
        } as Meta);
      }
    }
    const items = keys.map((k) => {
      const item = prev?.index.get(k) ?? index.get(k);
      if (!item) throw Error("DATABASE_RESPONSE_INVALID");
      index.set(k, item);
      return item;
    });
    const result = { manifest, index, items, counts: collectionCounts(items) };
    cache.delete(prefix);
    if (items.length <= 50000) {
      if (cache.size >= 3) cache.delete(cache.keys().next().value!);
      cache.set(prefix, result);
    }
    return result;
  }
  async function load(prefix: string, items: Meta[], op: string) {
    if (!items.length) return [];
    const rows = await counted("rpc", op, prefix, () =>
      query("SELECT o.object_key,o.payload" + fromKeys, [
        namespace,
        JSON.stringify(items.map((i) => i.object_key)),
      ]),
    );
    const data = new Map(rows.map((r) => [r.object_key, r.payload as NewsItem]));
    return items.map((m) => {
      const n = data.get(m.object_key);
      if (!n || n.id !== m.id) throw Error("DATABASE_RESPONSE_INVALID");
      return n;
    });
  }
  return {
    async page(prefix: string, view: string, page: number) {
      const s = await snapshot(prefix);
      const part = pageItems(s.items, view, page);
      return {
        ...part,
        items: await load(prefix, part.items, "collectionPage"),
        counts: { ...s.counts },
        totalItems: s.items.length,
      };
    },
    async candidates(prefix: string, hasIncoming: boolean) {
      const { items } = await snapshot(prefix);
      // Closed sources can supply a review by URL, title or case. Retain them for open reviews.
      const needContext =
        hasIncoming || items.some((n) => n.status === "review" || n.status === "error");
      const selected = needContext
        ? items
        : items.filter(
            (n) =>
              n.status === "queued" ||
              n.status === "industry" ||
              n.imageState === "pending" ||
              ["queued", "applying", "conflict"].includes(n.verification?.state || ""),
          );
      return load(prefix, selected, "collectorCandidates");
    },
  };
}
const reader = companyReader(execute);
export async function collectionCandidates(s: CollectionStore, hasIncoming: boolean) {
  return s.store.companyNamespace === namespace
    ? reader.candidates(s.root + "items/", hasIncoming)
    : s.list<NewsItem>("items");
}
export async function collectionPage(s: CollectionStore, view: string, page: number) {
  pageItems([], view, page);
  if (s.store.companyNamespace === namespace) return reader.page(s.root + "items/", view, page);
  const items = await s.list<NewsItem>("items");
  return {
    ...pageItems(items, view, page),
    counts: collectionCounts(items),
    totalItems: items.length,
  };
}

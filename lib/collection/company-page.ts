import { companyDb } from "../../shared/company-postgres.ts";
import { counted } from "../archive/telemetry.ts";
import { collectionCounts } from "./counts.ts";
import { pageItems } from "./pagination.ts";
import type { CollectionStore, NewsItem } from "./state.ts";

// Keep summaries and the page in one MVCC snapshot. Only selected payloads cross the socket.
export const pageSql = `WITH classified AS MATERIALIZED (
 SELECT h.object_key, v."capturedAt" AS captured, v."id" AS id,
 CASE WHEN v."imageState"='delegated' THEN NULL
 WHEN v."status"='queued' THEN 'automatic'
 WHEN v."status" IN ('review','error') THEN
 CASE WHEN v.verification->>'state' IN ('conflict','waiting')
 THEN v.verification->>'state' ELSE 'automatic' END
 ELSE v."status" END AS bucket
 FROM public.auspex_object_heads h JOIN public.auspex_objects o USING(namespace,object_key)
 CROSS JOIN LATERAL json_to_record(o.payload) AS v("capturedAt" text,id text,"imageState" text,status text,verification json)
 WHERE h.namespace=$1 AND h.head_key COLLATE "C">=$2 AND h.head_key COLLATE "C"<$2 || chr(127)
 AND substring(h.head_key from length($2)+1) ~ '^[^/]+/$'
), filtered AS (
 SELECT * FROM classified WHERE bucket IS NOT NULL AND ($3 IN ('all','sources') OR bucket=$3)
), stats AS (
 SELECT count(*)::int AS n,
 count(*) FILTER(WHERE bucket='automatic')::int AS automatic,
 count(*) FILTER(WHERE bucket='waiting')::int AS waiting,
 count(*) FILTER(WHERE bucket='conflict')::int AS conflict,
 count(*) FILTER(WHERE bucket='imported')::int AS imported,
 (SELECT count(*)::int FROM filtered) AS total FROM classified
), selected AS (
 SELECT * FROM filtered ORDER BY captured DESC,id COLLATE "C"
 LIMIT 50 OFFSET (SELECT least($4::bigint-1,greatest(0,(total-1)/50))*50 FROM stats)
)
SELECT stats.*,COALESCE((SELECT json_agg(o.payload ORDER BY s.captured DESC,s.id COLLATE "C")
 FROM selected s JOIN public.auspex_objects o ON o.namespace=$1 AND o.object_key=s.object_key),'[]'::json) AS items FROM stats`;

type Result = { n: number; total: number; items: NewsItem[] } & ReturnType<typeof collectionCounts>;
export function pageResult(result: Result, view: string, requested: number) {
  const { items, n, total, ...counts } = result;
  const pages = Math.max(1, Math.ceil(total / 50));
  return {
    items,
    totalItems: n,
    counts,
    pagination: { page: Math.min(pages, requested), pageSize: 50, pages, total, view },
  };
}
export async function collectionPage(s: CollectionStore, view: string, page: number) {
  pageItems([], view, page);
  if (s.store.companyNamespace === "company_stage") {
    const key = s.root + "items/";
    const [result] = await counted("rpc", "collectionPage", key, () =>
      companyDb().unsafe<Result[]>(pageSql, ["company_stage", key, view, page]),
    );
    return pageResult(result, view, page);
  }
  const items = await s.list<NewsItem>("items");
  return {
    ...pageItems(items, view, page),
    counts: collectionCounts(items),
    totalItems: items.length,
  };
}

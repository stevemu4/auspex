import { companyDb } from "../../shared/company-postgres.ts";
import { counted } from "./telemetry.ts";

// Reuse immutable legacy slots. No quota migration and no new grants are needed.
// Each claimant chooses the first available slot in its snapshot. A concurrent
// winner of the same primary key forces a new snapshot, including on replay.
export const slotSql = `WITH slots AS MATERIALIZED (
 SELECT object_key,payload->>'requestId' AS owner FROM public.auspex_objects
 WHERE namespace=$1 AND object_key COLLATE "C">=$2 AND object_key COLLATE "C"<$2||chr(127)
), prior AS (SELECT 1 FROM slots WHERE owner=$3 LIMIT 1),
 refunds AS (SELECT count(*) AS n FROM public.auspex_objects
 WHERE namespace=$1 AND object_key COLLATE "C">=$4 AND object_key COLLATE "C"<$4||chr(127)),
 free AS (SELECT $2||lpad(i::text,5,'0')||'.json' AS k
 FROM generate_series(0,least(99999,$5::int+(SELECT n FROM refunds)-1)) i
 WHERE NOT EXISTS(SELECT 1 FROM prior)
 AND NOT EXISTS(SELECT 1 FROM slots WHERE object_key=$2||lpad(i::text,5,'0')||'.json')
 ORDER BY i LIMIT 1),
 added AS (INSERT INTO public.auspex_objects(namespace,object_key,payload)
 SELECT $1,k,json_build_object('requestId',$3::text) FROM free ON CONFLICT DO NOTHING RETURNING 1)
 SELECT CASE WHEN EXISTS(SELECT 1 FROM prior) OR EXISTS(SELECT 1 FROM added) THEN 'ok'
 WHEN EXISTS(SELECT 1 FROM free) THEN 'race' ELSE 'full' END AS state`;
export const refundSql = `INSERT INTO public.auspex_objects(namespace,object_key,payload)
 SELECT $1,$4,json_build_object('requestId',$3::text) WHERE EXISTS(
 SELECT 1 FROM public.auspex_objects WHERE namespace=$1 AND object_key COLLATE "C">=$2
 AND object_key COLLATE "C"<$2||chr(127) AND payload->>'requestId'=$3)
 ON CONFLICT DO NOTHING`;
export async function companyQuota(
  namespace: string,
  root: string,
  requestId: string,
  limit: number,
  refund = false,
) {
  if (
    !/^archive-v1\/[\w-]+\/quota\/(ingest|xhs)\/\d{4}-\d{2}-\d{2}$/.test(root) ||
    !/^[-\w]{1,100}$/.test(requestId) ||
    !Number.isSafeInteger(limit) ||
    limit < 0
  )
    throw Error("INVALID_FIELDS");
  const args = [namespace, root + "/slots/", requestId, root + "/refunds/"];
  if (refund) {
    await counted("rpc", "quotaRefund", root, () =>
      companyDb().unsafe(refundSql, [...args.slice(0, 3), args[3] + requestId + ".json"]),
    );
    return true;
  }
  for (let retry = 0; retry < 24; retry++) {
    const [r] = await counted(
      "rpc",
      "quotaReserve",
      root,
      () => companyDb().unsafe(slotSql, [...args, limit]),
      retry > 0,
    );
    if (r?.state === "ok") return true;
    if (r?.state === "full") return false;
    if (r?.state !== "race") throw Error("DATABASE_RESPONSE_INVALID");
  }
  throw Error("QUOTA_BUSY");
}

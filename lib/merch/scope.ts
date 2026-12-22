import { createHash } from "node:crypto";
import { inactiveBrand } from "../collection/config.ts";
import type { SharingPolicy } from "../archive/sharing.ts";
import type { MerchCatalog, MerchItem, MerchPicture } from "../../app/merch/viewer";

export type MerchAccess = {
  canEdit: boolean;
  policy: Pick<SharingPolicy, "selection" | "caseIds"> | null;
};
const dataset = "auspex-tea-history-2024-2025";

export function merchCaseId(record: Pick<MerchItem, "archiveCaseId" | "caseId">) {
  if (record.archiveCaseId) return record.archiveCaseId;
  const digest = createHash("sha256").update(`${dataset}:${record.caseId}`).digest("hex");
  return `table-${digest.slice(0, 32)}`;
}

export function merchVisibility({ canEdit, policy }: MerchAccess) {
  const selected = canEdit || policy?.selection === "all" ? null : new Set(policy?.caseIds);
  const decisions = new Map<string, boolean>();
  function visible(record: Pick<MerchItem, "brand" | "caseId" | "archiveCaseId">) {
    if (inactiveBrand(record.brand)) return false;
    if (!selected) return true;
    if (record.archiveCaseId) return selected.has(record.archiveCaseId);
    if (!decisions.has(record.caseId)) {
      // Match the stable case ID produced by the archive table importer.
      decisions.set(record.caseId, selected.has(merchCaseId(record)));
    }
    return decisions.get(record.caseId) === true;
  }
  return { visible, unrestricted: selected === null };
}

export function projectMerch(
  input: MerchCatalog,
  pictures: readonly MerchPicture[],
  access: MerchAccess,
) {
  const { visible, unrestricted } = merchVisibility(access);
  const rows = input.rows.filter(visible);
  if (unrestricted && rows.length === input.rows.length && pictures.every(visible)) {
    return { catalog: input, photos: pictures, fullDownload: true };
  }
  const cases = new Set(rows.map((r) => r.caseId));
  const urls = new Set(rows.flatMap((r) => [...r.evidenceUrls]));
  const kindCounts: Record<string, number> = Object.fromEntries(
    input.kinds.map((kind) => [kind, 0]),
  );
  for (const row of rows) kindCounts[row.kind]++;
  return {
    catalog: {
      rows,
      kinds: input.kinds,
      roles: input.roles,
      sources: Object.fromEntries(Object.entries(input.sources).filter(([url]) => urls.has(url))),
      stats: {
        rows: rows.length,
        brands: new Set(rows.map((r) => r.brand)).size,
        coveredCases: cases.size,
        forms: new Set(rows.map((r) => r.form)).size,
        kindCounts,
      },
    },
    photos: pictures.filter((p) => cases.has(p.caseId) && visible(p)),
    fullDownload: false,
  };
}

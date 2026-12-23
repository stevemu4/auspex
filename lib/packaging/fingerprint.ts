import { createHash } from "node:crypto";
import type { MerchItem, MerchPicture } from "../../app/merch/viewer";
import spec from "./spec.json" with { type: "json" };
export const indexSchema = spec.schema;
export function indexFingerprint(rows: readonly MerchItem[], photos: readonly MerchPicture[]) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        spec,
        photos.map((p) => [p.id, p.caseId, p.brand, p.itemNames, p.archiveCaseId]),
        rows.map((r) => [r.rowId, r.caseId, r.brand, r.kind, r.form, r.name, r.archiveCaseId]),
      ]),
    )
    .digest("hex");
}

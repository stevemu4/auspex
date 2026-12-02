import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { root, read, atomic, lock, groups, type Finding } from "./state.ts";
import { digest, type CaseRepository, type ObjectStore } from "../archive/repository.ts";
export type Candidate = Finding & {
  id?: string;
  caseId: string;
  title: string;
  sourceUrl: string;
  imageUrl: string;
  sha256: string;
  status: string;
  reviewedAt?: string;
  reviewDecision?: {
    decision: string;
    caption: string;
    group: Finding["group"];
    rationale: string;
  };
};
export async function candidate(id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error("INVALID_ID");
  const row = await read<Candidate>(resolve(root(), "findings", id + ".json"));
  if (!row) throw Error("NOT_FOUND");
  return row;
}
export async function candidateAsset(row: Candidate) {
  const path = resolve(root(), "assets", digest(row.imageUrl)),
    meta = await read<{
      width: number;
      height: number;
      contentType: "image/png" | "image/jpeg" | "image/webp";
      sha256: string;
    }>(path + ".json");
  if (!meta || meta.sha256 !== row.sha256) throw Error("NOT_FOUND");
  const bytes = await readFile(path);
  if (digest(bytes) !== row.sha256) throw Error("INVALID_IMAGE");
  return { bytes, meta };
}
export async function reviewCandidate(
  id: string,
  decision: "approve" | "reject",
  repo: CaseRepository,
  store: ObjectStore,
  edits?: { caption?: string; group?: Finding["group"]; rationale?: string },
) {
  if (
    edits?.rationale !== undefined &&
    (typeof edits.rationale !== "string" || edits.rationale.length > 1200)
  )
    throw Error("INVALID_FIELDS");
  if (
    edits?.caption !== undefined &&
    (typeof edits.caption !== "string" || !edits.caption.trim() || edits.caption.length > 300)
  )
    throw Error("INVALID_FIELDS");
  if (edits?.group !== undefined && !groups.includes(edits.group)) throw Error("INVALID_FIELDS");
  const release = await lock("review-" + id);
  try {
    const row = await candidate(id);
    if (row.status !== "review") return row;
    if (decision === "approve") {
      const { bytes, meta } = await candidateAsset(row),
        record = await repo.get(row.caseId);
      if (!record) throw Error("NOT_FOUND");
      if (!record.evidence.some((e) => e.sha256 === row.sha256)) {
        const eid = "ds-image-" + row.sha256.slice(0, 24),
          blobKey = `archive-v1/local-preview/images/${eid}`,
          now = new Date().toISOString();
        await store.binaryPut(blobKey, Uint8Array.from(bytes).buffer);
        record.evidence.push({
          id: eid,
          caseId: record.id,
          kind: "image",
          blobKey,
          contentType: meta.contentType,
          caption: edits?.caption?.trim() || row.caption,
          imageGroup: edits?.group || row.group,
          imageWidth: meta.width,
          imageHeight: meta.height,
          imageUrl: row.imageUrl,
          url: row.sourceUrl,
          source: `报道配图 · ${edits?.caption?.trim() || row.caption}`,
          sourceLabel: "本地复核通过",
          text: `DS初筛依据：${row.reason}；本地复核：${edits?.rationale || "核对来源与画面后归入本活动。"}`,
          verbatim: [],
          observedAt: now,
          uploadedAt: now,
          uploadedBy: "local-preview",
          sha256: row.sha256,
        });
        await repo.save(record, record.version, "review-" + id.slice(0, 40));
      }
      row.status = "approved";
    } else row.status = "rejected";
    row.reviewedAt = new Date().toISOString();
    row.reviewDecision = {
      decision,
      caption: edits?.caption?.trim() || row.caption,
      group: edits?.group || row.group,
      rationale: edits?.rationale || "",
    };
    await atomic(resolve(root(), "findings", id + ".json"), row);
    return row;
  } finally {
    await release();
  }
}

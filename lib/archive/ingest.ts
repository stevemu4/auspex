import { assertSupportedRaster } from "./raster.ts";
import { withIngestLock } from "./ingest-lock.ts";
import { previewEnabled } from "./store";
import type { BlobCaseRepository } from "./repository";
import { digest, safeId } from "./repository";
import type { Draft, IngestJob, CaseRecord, Evidence, Fact } from "./domain";
import { matching, resolveCabinet, normalize, validateDraft } from "./domain";
import { extract, visionConfigured } from "./model";
import { checkUrl, fetchPublicText } from "./safe-fetch";
import { reserveQuota } from "./quota";
export async function ingest(
  repo: BlobCaseRepository,
  ownerId: string,
  form: FormData,
  actorId: string = ownerId,
) {
  const id = safeId(String(form.get("requestId") || ""));
  return withIngestLock(repo.store, repo.root, id, async () => {
    const existing = await repo.job(id);

    const text = String(form.get("text") || ""),
      url = String(form.get("url") || "");
    const file = form.get("file");
    if (!text && !url && !(file instanceof File && file.size)) throw new Error("INVALID_FIELDS");
    if (text.length > 20000 || url.length > 2000) throw Error("INVALID_FIELDS");
    if (url) checkUrl(url);
    let bytes: Buffer | undefined;
    if (file instanceof File && file.size > 4 * 1024 * 1024) throw Error("IMAGE_TOO_LARGE");
    const raw = file instanceof File && file.size ? Buffer.from(await file.arrayBuffer()) : null;
    const sha256 = raw ? digest(raw) : digest(url + "\n" + text);
    type Checkpoint = {
      fingerprint: string;
      stage: "prepared" | "extracting" | "extracted";
      material: string;
      draft?: Draft;
      mode?: "manual" | "model";
      recoveryMessage?: string;
    };
    const attemptKey = repo.root + `ingest-attempts-v2/${id}.json`;
    const fingerprint = digest(JSON.stringify([actorId, text, url, sha256]));
    const prior = await repo.store.get<Checkpoint>(attemptKey);
    if (prior && prior.fingerprint !== fingerprint) throw Error("INGEST_INPUT_CHANGED");
    if (existing) {
      if (
        !prior &&
        (existing.evidence.uploadedBy !== actorId ||
          existing.evidence.sha256 !== sha256 ||
          (existing.evidence.url || "") !== url ||
          (raw && existing.evidence.text !== text))
      )
        throw Error("INGEST_INPUT_CHANGED");
      return existing;
    }
    if (raw && file instanceof File) {
      if (!visionConfigured()) throw new Error("IMAGE_DISABLED");
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
        throw new Error("INVALID_IMAGE");
      assertSupportedRaster(raw);
      try {
        // Native image codecs must not block text ingestion or draft commits.
        // Load them only after image capability and format checks have passed.
        const { default: sharp } = await import("sharp");
        const pipeline = sharp(raw, { limitInputPixels: 25000000 });
        const meta = await pipeline.metadata();
        if (!["png", "jpeg", "webp"].includes(meta.format || "")) throw new Error();
        bytes = await pipeline
          .rotate()
          .resize({
            width: 2400,
            height: 2400,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: 88 })
          .toBuffer();
      } catch {
        throw new Error("INVALID_IMAGE");
      }
    }
    const duplicate = await repo.store.get<{ caseId: string }>(repo.root + `dedup/${sha256}.json`);
    if (
      duplicate &&
      (await repo.readableCase(duplicate.caseId))?.evidence.some((e) => e.sha256 === sha256)
    )
      return { id, duplicateCaseId: duplicate.caseId };
    const now = new Date().toISOString();
    const evidence: Omit<Evidence, "caseId"> = {
      id: "ev-" + id,
      kind: bytes ? "image" : url ? "link" : "text",
      url: url || undefined,
      text,
      verbatim: text ? [text] : [],
      source: url ? "公开链接" : bytes ? "图片截图" : "手动记录",
      observedAt: "",
      uploadedAt: now,
      uploadedBy: actorId,
      sha256,
    };
    let draft: Draft = {
      brand: "",
      category: "其他",
      type: "联名",
      title: "",
      ip: "",
      ipKind: "",
      start: "",
      end: "",
      observedAt: "",
      dateBasis: "首见",
      mechanic: "",
      threshold: "",
      merch: "",
      platforms: "",
      kolNote: "",
      source: evidence.source,
      lowFields: ["brand", "title", "start", "observedAt"],
      verbatim: [],
    };
    let mode: "manual" | "model" =
      !previewEnabled() && (process.env.RBB_KEY || bytes) ? "model" : "manual";
    const date = new Date(Date.now() + 28800000).toISOString().slice(0, 10),
      quotaRoot = repo.root + `quota/ingest/${date}`;
    const configured = Number(process.env.RBB_INGEST_DAILY_LIMIT || 60);
    const quota = await reserveQuota(
      repo.store,
      quotaRoot,
      id,
      Number.isFinite(configured) ? Math.max(1, Math.min(1000, configured)) : 60,
    );
    if (!quota.allowed) throw new Error("QUOTA_EXCEEDED");
    const legacy = !prior && (await repo.store.get(repo.root + `attempts/${id}.json`));
    const uncertain = prior?.stage === "extracting" || !!legacy;
    let recoveryMessage =
      prior?.recoveryMessage ||
      (uncertain && mode === "model"
        ? "上次自动提取未取得完整结果。原始材料已保留，请核对填写后保存；此次重试不会重复调用模型。"
        : undefined);
    if (uncertain) mode = "manual";
    else if (prior?.mode) mode = prior.mode;
    let material = prior?.material ?? text;
    if (!prior && url) {
      try {
        const body = await fetchPublicText(url);
        if (!body.trim()) throw Error("EMPTY_SOURCE");
        material += "\n" + body;
      } catch (error) {
        if (error instanceof Error && error.message === "INVALID_URL") throw error;
        recoveryMessage =
          error instanceof Error && error.message === "SOURCE_REQUIRES_LOCAL_CAPTURE"
            ? "该来源需本机采集。链接已保留，请补充正文或截图。"
            : "未读取到网页正文。链接已保留，请补充原文或截图后再确认。";
        if (!text.trim() && !bytes) mode = "manual";
      }
    }
    evidence.text = material;
    if (prior?.stage === "extracted" && prior.draft) {
      draft = prior.draft;
      evidence.verbatim = draft.verbatim;
    } else {
      await repo.store.put(attemptKey, {
        fingerprint,
        stage: "prepared",
        material,
        mode,
        recoveryMessage,
      });
      if (mode === "model") {
        // Persist before any paid effect. An interrupted call resumes as an editable
        // manual draft, never another charge with an uncertain previous outcome.
        await repo.store.put(attemptKey, { fingerprint, stage: "extracting", material });
        draft = {
          ...draft,
          ...(await extract(
            material,
            bytes ? `data:image/webp;base64,${bytes.toString("base64")}` : undefined,
            actorId,
          )),
        };
        evidence.verbatim = draft.verbatim;
      }
      await repo.store.put(attemptKey, {
        fingerprint,
        stage: "extracted",
        material,
        draft,
        mode,
        ...(recoveryMessage ? { recoveryMessage } : {}),
      });
    }
    if (bytes) {
      evidence.blobKey = repo.root + `blobs/${sha256}.webp`;
      await repo.store.binaryPut(evidence.blobKey, Uint8Array.from(bytes).buffer);
    }
    const job: IngestJob = {
      id,
      requestId: id,
      ownerId,
      createdAt: now,
      status: "ready",
      draft,
      evidence,
      mode,
      ...(recoveryMessage ? { recoveryMessage } : {}),
      candidates: matching(draft, await repo.list(), await repo.brands()),
    };
    await repo.putJob(job);
    return job;
    // Keep the same quota reservation across transient failures and retries.
  });
}

export async function commit(
  repo: BlobCaseRepository,
  ownerId: string,
  id: string,
  body: {
    fields: unknown;
    decision: unknown;
    targetCaseId?: unknown;
    version?: unknown;
  },
) {
  const job = await repo.job(id);
  if (!job) throw new Error("NOT_FOUND");
  if (job.caseId) {
    if (!(await repo.readableCase(job.caseId))) throw Error("NOT_FOUND");
    return { caseId: job.caseId };
  }
  const d = validateDraft(body.fields);
  if (!["new", "merge"].includes(String(body.decision))) throw new Error("INVALID_FIELDS");
  const merge = body.decision === "merge";
  const caseId = merge ? safeId(String(body.targetCaseId || "")) : "case-" + id;
  const current = merge ? await repo.get(caseId) : null;
  if (merge && (!current || current.withdrawnAt)) throw new Error("NOT_FOUND");

  if (current?.evidence.some((e) => e.id === job.evidence.id)) {
    await repo.reindex(caseId);
    job.status = "committed";
    job.caseId = caseId;
    await repo.putJob(job);
    return { caseId, evidenceId: job.evidence.id };
  }
  if (current && current.version !== Number(body.version)) throw Error("VERSION_CONFLICT");
  const brands = await repo.brands();
  const { known, name, aliases } = resolveCabinet(d.brand, brands);
  if (
    current &&
    current.brandId !== known?.id &&
    normalize(current.brandName) !== normalize(d.brand)
  )
    throw new Error("INVALID_FIELDS");
  const intent = { requestId: id, caseId, fields: d, merge };
  const intentKey = repo.root + `commit-intents/${id}.json`;
  try {
    await repo.store.put(intentKey, intent, true);
  } catch (e) {
    const back = await repo.store.get<typeof intent>(intentKey);
    if (!back) throw e;
    if (JSON.stringify(back) !== JSON.stringify(intent)) throw new Error("REQUEST_CONFLICT");
  }
  const duplicateKey = repo.root + `dedup/${job.evidence.sha256}.json`;
  try {
    await repo.store.put(duplicateKey, { caseId, requestId: id }, true);
  } catch (e) {
    const back = await repo.store.get<{ caseId: string; requestId: string }>(duplicateKey);
    if (!back) throw e;
    if (back.requestId !== id) {
      const saved = await repo.readableCase(back.caseId);
      if (saved?.evidence.some((e) => e.sha256 === job.evidence.sha256)) {
        job.status = "committed";
        job.caseId = back.caseId;
        await repo.putJob(job);
        return { caseId: back.caseId, duplicate: true };
      }
      throw new Error("REQUEST_CONFLICT");
    }
  }
  const brandId = known?.id || "b-" + digest(normalize(name)).slice(0, 20);
  const now = new Date().toISOString();
  await repo.putBrand({
    id: brandId,
    name,
    aliases,
    category: d.category,
    createdAt: now,
    updatedAt: now,
  });
  const evidence: Evidence = {
    ...job.evidence,
    caseId,
    source: d.source,
    observedAt: d.observedAt,
  };
  const pairs = [
    ["周期", d.end ? `${d.start} 至 ${d.end}` : d.start],
    ["机制", d.mechanic],
    ["门槛", d.threshold],
    ["周边", d.merch],
    ["平台", d.platforms],
    ["达人", d.kolNote],
    ["联名 IP", d.ip],
    ["IP 类别", d.ip ? d.ipKind : ""],
  ];
  const facts: Fact[] = pairs
    .filter(([, v]) => v)
    .map(([key, value], i) => ({
      id: `f-${id}-${i}`,
      caseId,
      key,
      value,
      evidenceIds: [evidence.id],
      confidence: "low",
    }));
  const c: CaseRecord = current
    ? {
        ...current,
        ip: current.ip || (d.ip ? { name: d.ip, kind: d.ipKind || "其他" } : undefined),
        evidence: [...current.evidence.filter((e) => e.id !== evidence.id), evidence],
        facts: [...current.facts, ...facts],
      }
    : {
        id: caseId,
        brandId,
        brandName: name,
        category: known?.category || d.category,
        type: d.type,
        title: d.title,
        ip: d.ip ? { name: d.ip, kind: d.ipKind || "其他" } : undefined,
        start: d.start,
        end: d.end || undefined,
        dateBasis: d.dateBasis,
        mechanic: d.mechanic,
        threshold: d.threshold,
        merch: d.merch.split(/[、,，]/).filter(Boolean),
        platforms: d.platforms.split(/[、,，]/).filter(Boolean),
        kolNote: d.kolNote,
        stage: 0,
        evidenceCount: 1,
        ownerId,
        createdAt: now,
        updatedAt: now,
        version: 0,
        requestId: id,
        evidence: [evidence],
        facts,
        runs: [],
        signal: { reportPublished: false },
      };
  await repo.save(c, merge ? Number(body.version) : 0, "commit-" + id);
  job.status = "committed";
  job.caseId = caseId;
  await repo.putJob(job);
  return { caseId, evidenceId: evidence.id };
}

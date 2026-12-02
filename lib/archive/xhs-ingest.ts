import { CollectionStore } from "../collection/state.ts";
import { brandFor, inactiveBrand } from "../collection/config.ts";
import { timingSafeEqual, createHash } from "node:crypto";
import { BlobCaseRepository, digest, safeId, type ObjectStore } from "./repository.ts";
import { matching, type IngestJob } from "./domain.ts";
import { readSharingPolicy } from "./sharing.ts";
import { reserveQuota } from "./quota.ts";
import { assertArchiveWritable } from "./maintenance.ts";

export interface XhsCapture {
  noteId: string;
  account: string;
  brand: string;
  url: string;
  title: string;
  body: string;
  tags: string[];
  images: string[];
  publishedAt: string | null;
  publishedRaw: string;
  precision: string | null;
  capturedAt: string;
  likes: number | null;
  collects: number | null;
  comments: number | null;
}
type Env = Record<string, string | undefined>;
type Account = { brand: string; profileId: string };
const fail = (code: string): never => {
  throw new Error(code);
};
function str(v: unknown, max: number, required = false): string {
  if (typeof v !== "string" || v.length > max || (required && !v.trim()))
    return fail("INVALID_FIELDS");
  return v;
}
function date(v: unknown, required = false): string | null {
  if (v == null && !required) return null;
  if (
    typeof v !== "string" ||
    v.length > 40 ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(v) ||
    !Number.isFinite(Date.parse(v))
  )
    return fail("INVALID_FIELDS");
  return new Date(v).toISOString();
}
function count(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) return fail("INVALID_FIELDS");
  return v;
}
function strings(v: unknown, max: number, length: number): string[] {
  if (!Array.isArray(v) || v.length > max) return fail("INVALID_FIELDS");
  return v.map((s) => str(s, length, true));
}
export function authenticateXhs(request: Request, env: Env) {
  const token = env.AUSPEX_XHS_INGEST_TOKEN;
  if (!token || token.length < 32 || !env.AUSPEX_XHS_OWNER_ID || !env.AUSPEX_XHS_ACCOUNTS)
    fail("XHS_DISABLED");
  const supplied = request.headers.get("authorization") || "";
  const hash = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(hash(supplied), hash(`Bearer ${token}`))) fail("UNAUTHORIZED");
  return safeId(env.AUSPEX_XHS_OWNER_ID!);
}
export function validateCapture(raw: unknown, accounts: Record<string, Account>): XhsCapture {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("INVALID_FIELDS");
  const n = raw as Record<string, unknown>;
  const noteId = str(n.noteId, 24, true),
    account = str(n.account, 60, true);
  if (!/^[a-f0-9]{24}$/.test(noteId) || !/^[a-z0-9-]+$/.test(account)) fail("INVALID_FIELDS");
  const allowed = Object.hasOwn(accounts, account) ? accounts[account] : undefined;
  if (!allowed || typeof allowed.brand !== "string" || !/^[a-f0-9]{24}$/.test(allowed.profileId))
    return fail("FORBIDDEN");
  if (inactiveBrand(str(n.brand, 100, true))) fail("FORBIDDEN");
  if (str(n.brand, 100, true) !== allowed.brand) fail("FORBIDDEN");
  const url = new URL(str(n.url, 2000, true));
  if (
    url.protocol !== "https:" ||
    !["www.xiaohongshu.com", "xiaohongshu.com"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    (url.pathname !== `/user/profile/${allowed.profileId}/${noteId}` &&
      url.pathname !== `/explore/${noteId}` &&
      url.pathname !== `/discovery/item/${noteId}`)
  )
    fail("INVALID_FIELDS");
  // Persist a public source URL, never the browser's temporary access token.
  const canonical = `https://www.xiaohongshu.com/explore/${noteId}`;
  const images = strings(n.images, 9, 2000);
  for (const image of images) {
    const u = new URL(image);
    if (
      !["http:", "https:"].includes(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      !u.hostname.endsWith(".xhscdn.com")
    )
      fail("INVALID_FIELDS");
  }
  const publishedAt = date(n.publishedAt),
    capturedAt = date(n.capturedAt, true)!;
  if (
    Date.parse(capturedAt) > Date.now() + 300_000 ||
    (publishedAt && Date.parse(publishedAt) > Date.parse(capturedAt) + 86400_000)
  )
    fail("INVALID_FIELDS");
  const precision = n.precision == null ? null : str(n.precision, 20);
  if (precision !== null && !["exact", "minute", "day"].includes(precision)) fail("INVALID_FIELDS");
  return {
    noteId,
    account,
    brand: allowed.brand,
    url: canonical,
    title: str(n.title, 500, true),
    body: str(n.body, 20000, true),
    tags: strings(n.tags, 20, 100),
    images,
    publishedAt,
    publishedRaw: str(n.publishedRaw, 200),
    precision,
    capturedAt,
    likes: count(n.likes),
    collects: count(n.collects),
    comments: count(n.comments),
  };
}

/** Idempotent, create-only delivery. Never fetches a URL, calls a model or commits a case. */
export async function receiveCapture(
  store: ObjectStore,
  ownerId: string,
  n: XhsCapture,
  limit = 80,
) {
  const repo = new BlobCaseRepository(store, ownerId);
  const id = `xhs-${n.noteId}`;
  const fingerprint = digest(
    JSON.stringify({
      account: n.account,
      brand: n.brand,
      title: n.title,
      body: n.body,
      tags: n.tags,
      publishedAt: n.publishedAt,
    }),
  );
  const receipt = (job: IngestJob) => {
    if (job.evidence.xhs?.contentHash !== fingerprint) return fail("REQUEST_CONFLICT");
    return { noteId: n.noteId, jobId: id, status: "duplicate" as const, state: job.status };
  };
  const old = await repo.job(id);
  if (old) return receipt(old);
  const day = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
  if (!(await reserveQuota(store, repo.root + `quota/xhs/${day}`, id, limit)).allowed)
    fail("QUOTA_EXCEEDED");
  const source = `小红书 · ${n.brand}（本机采集，待核）`;
  const observedAt = new Date(Date.parse(n.capturedAt) + 28800000).toISOString().slice(0, 10);
  const draft: IngestJob["draft"] = {
    brand: n.brand,
    category: "其他",
    type: "节点",
    title: n.title,
    ip: "",
    ipKind: "",
    start: "",
    end: "",
    observedAt,
    dateBasis: "首见",
    mechanic: "",
    threshold: "",
    merch: "",
    platforms: "小红书",
    kolNote: "",
    source,
    lowFields: ["type", "start", "end", "mechanic", "threshold", "merch"],
    verbatim: [n.body],
  };
  const job: IngestJob = {
    id,
    requestId: id,
    ownerId,
    createdAt: new Date().toISOString(),
    status: "ready",
    mode: "manual",
    draft,
    evidence: {
      id: `ev-${id}`,
      kind: "link",
      url: n.url,
      text: `${n.title}\n\n${n.body}`,
      verbatim: [n.body],
      source,
      observedAt,
      uploadedAt: new Date().toISOString(),
      uploadedBy: "collector-xhs-watch",
      sha256: digest(n.url + "\n" + n.body),
      xhs: { ...n, contentHash: fingerprint },
    },
    candidates: matching(draft, await repo.list(), await repo.brands()),
  };
  try {
    await store.put(repo.root + `jobs/${id}.json`, job, true);
  } catch (error) {
    const back = await repo.job(id);
    if (back) return receipt(back);
    throw error;
  }
  return { noteId: n.noteId, jobId: id, status: "accepted" as const, state: "ready" as const };
}

/** Public account identifiers only; token remains on the sender and server. */
export async function effectiveXhsAccounts(
  store: ObjectStore,
  owner: string,
  env: Env = process.env,
): Promise<Record<string, Account>> {
  const accounts: Record<string, Account> = JSON.parse(env.AUSPEX_XHS_ACCOUNTS || "{}");
  if (!accounts || typeof accounts !== "object" || Array.isArray(accounts))
    throw Error("XHS_DISABLED");
  for (const [id, a] of Object.entries(accounts))
    if (!brandFor(id) || inactiveBrand(a.brand)) delete accounts[id];
  for (const s of await new CollectionStore(store, owner).list<{
    id: string;
    enabled: boolean;
    profileId?: string;
  }>("sources")) {
    if (!s.id.startsWith("xhs-")) continue;
    const id = s.id.slice(4),
      b = brandFor(id);
    if (!b) continue;
    if (!s.enabled) delete accounts[id];
    else if (s.profileId) accounts[id] = { brand: b.name, profileId: s.profileId };
  }
  return accounts;
}

/** Shared with HTTP tests so authentication, bounded input and owner binding are exercised. */
export async function handleXhsRequest(
  request: Request,
  getStore: () => ObjectStore,
  env: Env = process.env,
) {
  const respond = (data: unknown, status: number) =>
    Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  let stage = "authentication";
  try {
    const ownerId = authenticateXhs(request, env);
    assertArchiveWritable(env);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      fail("INVALID_FIELDS");
    const reader = request.body?.getReader();
    if (!reader) return fail("INVALID_FIELDS");
    let size = 0;
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 128 * 1024) {
        await reader.cancel();
        fail("TOO_LARGE");
      }
      chunks.push(value);
    }
    let raw: unknown, accounts: Record<string, Account>;
    try {
      raw = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      accounts = JSON.parse(env.AUSPEX_XHS_ACCOUNTS!);
    } catch {
      return fail("INVALID_FIELDS");
    }
    if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) fail("XHS_DISABLED");
    const store = getStore();
    stage = "accounts";
    accounts = await effectiveXhsAccounts(store, ownerId, env);
    const capture = validateCapture(raw, accounts);
    stage = "sharing";
    const policy = await readSharingPolicy(store);
    // Production requires the existing shared archive, never a client-supplied owner.
    const preview =
      env.NODE_ENV === "development" &&
      env.AUSPEX_LOCAL_PREVIEW === "1" &&
      ownerId === "local-preview";
    if (policy ? policy.ownerId !== ownerId : !preview) fail("FORBIDDEN");
    const configured = Number(env.AUSPEX_XHS_DAILY_LIMIT || 80);
    const limit = Number.isSafeInteger(configured) ? Math.max(1, Math.min(500, configured)) : 80;
    stage = "receive";
    const result = await receiveCapture(store, ownerId, capture, limit);
    return respond({ ok: true, ...result }, result.status === "accepted" ? 202 : 200);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const statuses: Record<string, number> = {
      ARCHIVE_MAINTENANCE: 503,
      XHS_DISABLED: 503,
      UNAUTHORIZED: 401,
      FORBIDDEN: 403,
      INVALID_FIELDS: 400,
      INVALID_ID: 400,
      TOO_LARGE: 413,
      REQUEST_CONFLICT: 409,
      QUOTA_EXCEEDED: 429,
    };
    const storageFailure =
      /^DATABASE_(?:UNAVAILABLE|RESPONSE_INVALID|AUTH_FAILED|REQUEST_FAILED_[0-9]{3}|RESOURCE_ISOLATED)$/.test(
        code,
      );
    const cause = (error as { cause?: { name?: string; code?: string; cause?: { code?: string } } })
      ?.cause;
    const detail = cause?.cause?.code || cause?.code || cause?.name;
    return respond(
      {
        ok: false,
        ...(storageFailure
          ? { stage, ...(detail && /^[A-Za-z0-9_]+$/.test(detail) ? { detail } : {}) }
          : {}),
        code:
          statuses[code] || storageFailure
            ? code
            : error instanceof TypeError
              ? "INVALID_FIELDS"
              : "REQUEST_FAILED",
      },
      statuses[code] || (storageFailure ? 503 : error instanceof TypeError ? 400 : 500),
    );
  }
}

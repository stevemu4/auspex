import { accountWrite, mergeHistoryEntries, jsonBytes } from "../../../shared/account-guards";
import { atomicBlobStore } from "../../../shared/atomic-blob-store";
import { previewEnabled } from "../../../lib/archive/store";
import { archiveContext, sameOrigin } from "../../../lib/archive/access";
import { getWorkbenchHistory, putWorkbenchHistory } from "../../../lib/archive/plan-history";
import { type StoredHistoryEntry } from "../../platform-storage";

export const dynamic = "force-dynamic";

const HISTORY_BATCH_LIMIT = 1000;
const MAX_BODY_BYTES = 6_000_000;
const MAX_ENTRY_JSON_BYTES = 750_000;
const VALID_ID = /^[A-Za-z0-9_-]{1,100}$/;

type IncomingEntry = {
  id?: unknown;
  createdAt?: unknown;
  brand?: unknown;
  campaignName?: unknown;
  overallConfidence?: unknown;
  form?: unknown;
  result?: unknown;
};

function boundedString(value: unknown, fallback: string, maxLength = 300) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeEntry(value: unknown) {
  if (!isRecord(value)) throw new Error("历史记录格式无效");
  const entry = value as IncomingEntry;
  const id = typeof entry.id === "string" && VALID_ID.test(entry.id) ? entry.id : "";
  if (!id || !isRecord(entry.form) || !isRecord(entry.result)) {
    throw new Error("历史记录缺少必要字段");
  }

  const timestamp = typeof entry.createdAt === "string" ? Date.parse(entry.createdAt) : Number.NaN;
  const createdAt = Number.isFinite(timestamp)
    ? new Date(timestamp).toISOString()
    : new Date().toISOString();
  const confidence =
    entry.overallConfidence === "high" ||
    entry.overallConfidence === "medium" ||
    entry.overallConfidence === "low"
      ? entry.overallConfidence
      : "medium";
  const formJson = JSON.stringify(entry.form);
  const resultJson = JSON.stringify(entry.result);

  if (
    new TextEncoder().encode(formJson).byteLength > MAX_ENTRY_JSON_BYTES ||
    new TextEncoder().encode(resultJson).byteLength > MAX_ENTRY_JSON_BYTES
  ) {
    throw new Error("单条历史记录过大，无法同步");
  }

  return {
    id,
    createdAt,
    brand: boundedString(entry.brand, "未命名品牌"),
    campaignName: boundedString(entry.campaignName, "未命名方案"),
    overallConfidence: confidence,
    form: entry.form,
    result: entry.result,
  };
}

async function historyWrite<T>(owner: string, write: () => Promise<T>) {
  // Local preview does not have access to production coordination storage.
  return previewEnabled() ? write() : accountWrite(atomicBlobStore(), owner, "history", write);
}
async function listHistory(ownerKey: string) {
  return getWorkbenchHistory(ownerKey);
}

async function requireOwnerKey() {
  try {
    return (await archiveContext()).user.id;
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHORIZED") return null;
    throw e;
  }
}

function routeError(error: unknown) {
  if (error instanceof Error && error.message === "HISTORY_CAP")
    return Response.json(
      { error: "账号历史超过5MB保存上限，原记录未删除；请先导出备份或整理历史" },
      { status: 413 },
    );
  if (error instanceof Error && error.message === "PLAN_BUSY")
    return Response.json({ error: "历史正在同步，请稍后重试" }, { status: 409 });
  console.error("Cloud history request failed", error);
  return Response.json({ error: "云端历史暂不可用，请稍后重试" }, { status: 500 });
}

export async function GET() {
  const ownerKey = await requireOwnerKey();
  if (!ownerKey) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  try {
    return Response.json({ history: await listHistory(ownerKey) });
  } catch (error) {
    return routeError(error);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
  } catch {
    return Response.json({ error: "请求来源无效" }, { status: 403 });
  }
  const ownerKey = await requireOwnerKey();
  if (!ownerKey) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return Response.json({ error: "历史记录总量过大" }, { status: 413 });
    }

    const payload = JSON.parse(raw) as { entries?: unknown };
    if (!Array.isArray(payload.entries)) {
      return Response.json({ error: "entries 必须为数组" }, { status: 400 });
    }

    if (payload.entries.length > HISTORY_BATCH_LIMIT)
      return Response.json({ error: "单次最多同步1000条记录，原历史未改变" }, { status: 413 });
    const entries = payload.entries.map(normalizeEntry) as StoredHistoryEntry[];
    return await historyWrite(ownerKey, async () => {
      const existing = await listHistory(ownerKey);
      const retained = mergeHistoryEntries(existing, entries);
      await putWorkbenchHistory(ownerKey, retained);

      return Response.json({
        history: await listHistory(ownerKey),
        bytes: jsonBytes(retained),
        limitBytes: 5_000_000,
      });
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Response.json({ error: "请求内容不是有效 JSON" }, { status: 400 });
    }
    if (
      error instanceof Error &&
      (error.message.includes("格式无效") ||
        error.message.includes("必要字段") ||
        error.message.includes("过大"))
    ) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    return routeError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
  } catch {
    return Response.json({ error: "请求来源无效" }, { status: 403 });
  }
  const ownerKey = await requireOwnerKey();
  if (!ownerKey) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  try {
    const payload = (await request.json()) as { id?: unknown };
    const id = typeof payload.id === "string" && VALID_ID.test(payload.id) ? payload.id : "";
    if (!id) {
      return Response.json({ error: "历史记录 ID 无效" }, { status: 400 });
    }

    return await historyWrite(ownerKey, async () => {
      const retained = (await listHistory(ownerKey)).filter((entry) => entry.id !== id);
      await putWorkbenchHistory(ownerKey, retained);

      return Response.json({ history: await listHistory(ownerKey) });
    });
  } catch (error) {
    return routeError(error);
  }
}

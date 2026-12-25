import { dnsFallbackFetch } from "./dns-fetch.ts";
import {
  collectionBudgetShare,
  spendEnabled,
  requireSpendRoom,
  worstCallNanoCny,
} from "./spend-budget.ts";
import { lockPlanJob } from "./plan-execution.ts";
import { atomicBlobStore } from "./atomic-blob-store.ts";
import {
  estimateModelCost,
  estimateToolCost,
  toolResultKind,
  type CostEstimate,
} from "./model-pricing.ts";

export type ModelTokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedPromptTokens?: number;
  usageReported?: boolean;
};

export type StoredProviderUsage = {
  usageDate: string;
  updatedAt: string;
  deepseek: ModelTokenUsage & {
    requests: number;
    costedRequests?: number;
    minNanoCny?: number;
    maxNanoCny?: number;
    unpricedNanoCny?: number;
    abortedRequests?: number;
    toolRequests?: number;
  };
};

export type ProviderUsageDelta = {
  studio?: Partial<ModelTokenUsage> & {
    requests: number;
    images: number;
    mode: string;
    estimateNanoCny?: number | null;
    unpricedNanoCny: number;
  };
  deepseek?: Partial<ModelTokenUsage> & {
    requests?: number;
    cost?: CostEstimate | null;
    unpricedNanoCny?: number;
    abortedRequests?: number;
    toolRequests?: number;
  };
};

function getDataStore() {
  return atomicBlobStore();
}

function wholeNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function providerUsageKey(usageDate: string) {
  return `provider-usage/${usageDate}.json`;
}

export function shanghaiUsageDate(now = Date.now()) {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function normalizeModelTokenUsage(value: unknown): ModelTokenUsage {
  const usage = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const promptTokens = wholeNumber(usage.prompt_tokens ?? usage.input_tokens);
  const completionTokens = wholeNumber(usage.completion_tokens ?? usage.output_tokens);
  const numeric = (v: unknown) =>
    v !== null && v !== undefined && Number.isFinite(Number(v)) && Number(v) >= 0;
  const details = usage.prompt_tokens_details as Record<string, unknown> | undefined;
  const cached = usage.prompt_cache_hit_tokens ?? details?.cached_tokens;
  const missed = usage.prompt_cache_miss_tokens;
  const cachedPromptTokens =
    numeric(cached) && Number(cached) <= promptTokens
      ? wholeNumber(cached)
      : numeric(missed) && Number(missed) <= promptTokens
        ? promptTokens - wholeNumber(missed)
        : undefined;
  return {
    promptTokens,
    completionTokens,
    totalTokens: wholeNumber(usage.total_tokens) || promptTokens + completionTokens,
    usageReported:
      numeric(usage.prompt_tokens ?? usage.input_tokens) &&
      numeric(usage.completion_tokens ?? usage.output_tokens),
    ...(cachedPromptTokens === undefined ? {} : { cachedPromptTokens }),
  };
}

export function emptyProviderUsage(usageDate: string): StoredProviderUsage {
  return {
    usageDate,
    updatedAt: new Date(0).toISOString(),
    deepseek: {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    },
  };
}

export function mergeProviderUsage(
  current: StoredProviderUsage,
  delta: ProviderUsageDelta,
): StoredProviderUsage {
  return {
    usageDate: current.usageDate,
    updatedAt: new Date().toISOString(),
    deepseek: {
      requests: current.deepseek.requests + wholeNumber(delta.deepseek?.requests),
      promptTokens: current.deepseek.promptTokens + wholeNumber(delta.deepseek?.promptTokens),
      completionTokens:
        current.deepseek.completionTokens + wholeNumber(delta.deepseek?.completionTokens),
      totalTokens: current.deepseek.totalTokens + wholeNumber(delta.deepseek?.totalTokens),
      cachedPromptTokens:
        wholeNumber(current.deepseek.cachedPromptTokens) +
        wholeNumber(delta.deepseek?.cachedPromptTokens),
      costedRequests:
        wholeNumber(current.deepseek.costedRequests) +
        (delta.deepseek?.cost ? wholeNumber(delta.deepseek.requests) : 0),
      minNanoCny:
        wholeNumber(current.deepseek.minNanoCny) + wholeNumber(delta.deepseek?.cost?.minNanoCny),
      maxNanoCny:
        wholeNumber(current.deepseek.maxNanoCny) + wholeNumber(delta.deepseek?.cost?.maxNanoCny),
      unpricedNanoCny:
        wholeNumber(current.deepseek.unpricedNanoCny) +
        (delta.deepseek?.unpricedNanoCny === undefined
          ? delta.deepseek?.cost
            ? 0
            : wholeNumber(delta.deepseek?.requests) * unpricedNanoCny()
          : wholeNumber(delta.deepseek.unpricedNanoCny)),
      abortedRequests:
        wholeNumber(current.deepseek.abortedRequests) +
        wholeNumber(delta.deepseek?.abortedRequests),
      toolRequests:
        wholeNumber(current.deepseek.toolRequests) + wholeNumber(delta.deepseek?.toolRequests),
    },
  };
}

export async function readProviderUsageDay(
  usageDate: string,
  store: ProviderLedgerStore = getDataStore(),
) {
  const value = await store.get(providerUsageKey(usageDate), {
    type: "json",
    consistency: "strong",
  });
  const stored = value as StoredProviderUsage | null;
  let result = stored
    ? { usageDate: stored.usageDate, updatedAt: stored.updatedAt, deepseek: stored.deepseek }
    : emptyProviderUsage(usageDate);
  if (result.deepseek.unpricedNanoCny === undefined)
    result = {
      ...result,
      deepseek: {
        ...result.deepseek,
        unpricedNanoCny:
          Math.max(0, result.deepseek.requests - (result.deepseek.costedRequests || 0)) *
          unpricedNanoCny(),
      },
    };
  const events: (ProviderCallEvent | ProviderUsageDelta)[] = [];
  const { blobs } = await store.list({
    prefix: `provider-usage-events/${usageDate}/`,
    consistency: "strong",
  });
  // Append-only deltas avoid lost updates when several model calls finish together.
  for (let offset = 0; offset < blobs.length; offset += 30) {
    const keys = blobs.slice(offset, offset + 30).map((b) => b.key);
    const batch = store.getMany
      ? await store.getMany(keys)
      : await Promise.all(
          keys.map((key) => store.get(key, { type: "json", consistency: "strong" })),
        );
    for (const event of batch) {
      if (!event) throw Error("PROVIDER_USAGE_EVENT_UNAVAILABLE");
      events.push(event as ProviderCallEvent | ProviderUsageDelta);
    }
  }
  // A durable preflight intent also counts after a worker is killed before its
  // finally block. Final events replace intents by ID; never count both.
  const finalized = new Set(blobs.map(({ key }) => key.split("/").at(-1)));
  const pending = await store.list({
    prefix: `provider-call-intents/${usageDate}/`,
    consistency: "strong",
  });
  for (const { key } of pending.blobs) {
    if (finalized.has(key.split("/").at(-1))) continue;
    const intent = (await store.get(key, {
      type: "json",
      consistency: "strong",
    })) as ProviderCallEvent | null;
    if (!intent) throw Error("PROVIDER_USAGE_EVENT_UNAVAILABLE");
    events.push(intent);
  }
  return { legacy: result, events };
}

export async function getStoredProviderUsage(
  usageDate: string,
  store: ProviderLedgerStore = getDataStore(),
) {
  const { legacy, events } = await readProviderUsageDay(usageDate, store);
  return events.reduce<StoredProviderUsage>(
    (total, event) => mergeProviderUsage(total, event),
    legacy,
  );
}

export async function recordProviderUsage(
  usageDate: string,
  delta: ProviderUsageDelta,
  store = getDataStore(),
) {
  await store.setJSON(`provider-usage-events/${usageDate}/${crypto.randomUUID()}.json`, delta, {
    onlyIfNew: true,
  });
}

/** Only metadata is persisted: never prompts, response text, URLs or credentials. */
export interface ProviderLedgerStore {
  acquireLock?(prefix: string, ttlMs: number): Promise<() => Promise<void>>;
  rateLimit?(prefix: string, limit: number, expiresAt: number): Promise<void>;
  latest?<T>(prefix: string): Promise<T | null>;
  spendTotal?(date: string): Promise<number>;
  reserveProviderCall?(
    key: string,
    event: ProviderCallEvent,
    reserveNanoCny: number,
    capNanoCny: number,
  ): Promise<void>;
  getMany?(keys: string[]): Promise<unknown[]>;
  get(key: string, options: { type: "json"; consistency: "strong" }): Promise<unknown>;
  setJSON(key: string, value: unknown, options?: { onlyIfNew?: boolean }): Promise<unknown>;
  list(options: { prefix: string; consistency: "strong" }): Promise<{ blobs: { key: string }[] }>;
}
export type AccountOperation =
  | "research"
  | "calendar-insights"
  | "extract"
  | "reverse"
  | "brief"
  | "studio";
export type CallAttribution =
  | { kind: "account"; accountId: string; operation: AccountOperation }
  | { kind: "system"; operation: "collection" };
export type ProviderCall = {
  attribution?: CallAttribution;
  provider: "deepseek" | "vision" | "openai";
  endpoint: string;
  model: string;
  usage: unknown | null;
  startedAt: number;
  requestKey: string;
  outcome: "ok" | "http_error" | "aborted" | "invalid_response" | "in_flight";
  finishReason?: string | null;
  toolResult?: "nonempty" | "empty" | "unknown";
  reservedNanoCny?: number;
  spendGateEnabled?: boolean;
  unpricedCallCny?: string;
};
export type ProviderCallEvent = ProviderUsageDelta & {
  budgetGuarded?: boolean;
  schema: 2;
  call: Omit<ProviderCall, "usage" | "unpricedCallCny">;
};
export function unpricedNanoCny(configured = process.env.AUSPEX_UNPRICED_CALL_CNY) {
  const value = Number(configured ?? "0.10");
  if (!Number.isFinite(value) || value <= 0 || value > 50)
    throw Error("UNPRICED_CALL_CONFIG_INVALID");
  return Math.ceil(value * 1_000_000_000);
}
export async function providerEventKey(call: Pick<ProviderCall, "startedAt" | "requestKey">) {
  if (!call.requestKey || call.requestKey.length > 512 || !Number.isFinite(call.startedAt))
    throw Error("INVALID_PROVIDER_CALL");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(call.requestKey));
  const id = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
  return `provider-usage-events/${shanghaiUsageDate(call.startedAt)}/${id}.json`;
}
function validatedAttribution(value: CallAttribution | undefined): CallAttribution | undefined {
  if (value === undefined) return undefined; // Historical callers remain compatible.
  if (value.kind === "system" && value.operation === "collection")
    return { kind: "system", operation: "collection" };
  if (
    value.kind === "account" &&
    typeof value.accountId === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value.accountId) &&
    ["research", "calendar-insights", "extract", "reverse", "brief"].includes(value.operation)
  )
    return { kind: "account", accountId: value.accountId, operation: value.operation };
  throw Error("INVALID_CALL_ATTRIBUTION");
}
function providerEvent(call: ProviderCall): ProviderCallEvent {
  const attribution = validatedAttribution(call.attribution);
  // Endpoint must be a path, not a URL/query that could contain private inputs.
  if (!/^\/[a-zA-Z0-9/_-]{1,100}$/.test(call.endpoint) || call.model.length > 150)
    throw Error("INVALID_PROVIDER_CALL");
  const usage = normalizeModelTokenUsage(call.usage);
  const tools = call.endpoint.includes("/tools/");
  const cost =
    call.provider === "deepseek"
      ? tools
        ? estimateToolCost(call.endpoint, call.startedAt, call.outcome, call.toolResult)
        : estimateModelCost(usage, call.model, call.startedAt)
      : null;
  return {
    schema: 2,
    call: {
      ...(attribution ? { attribution } : {}),
      provider: call.provider,
      endpoint: call.endpoint,
      model: call.model,
      startedAt: call.startedAt,
      requestKey: call.requestKey,
      outcome: call.outcome,
      ...(tools ? { toolResult: call.toolResult || ("unknown" as const) } : {}),
      finishReason: [
        "stop",
        "length",
        "tool_calls",
        "content_filter",
        "insufficient_system_resource",
      ].includes(call.finishReason || "")
        ? call.finishReason
        : null,
    },
    deepseek: {
      requests: 1,
      ...usage,
      cost,
      unpricedNanoCny: cost
        ? 0
        : call.reservedNanoCny !== undefined
          ? call.reservedNanoCny
          : unpricedNanoCny(call.unpricedCallCny),
      abortedRequests: Number(call.outcome === "aborted"),
      toolRequests: Number(tools),
    },
  };
}
async function writeOnce(store: ProviderLedgerStore, key: string, event: ProviderCallEvent) {
  try {
    await store.setJSON(key, event, { onlyIfNew: true });
    return { created: true, event };
  } catch (error) {
    const old = (await store.get(key, {
      type: "json",
      consistency: "strong",
    })) as ProviderCallEvent | null;
    // A lost write response is safe; a conflicting ID is not silently accepted.
    if (!old || JSON.stringify(old) !== JSON.stringify(event)) throw error;
    return { created: false, event: old };
  }
}
export async function recordProviderCall(
  call: ProviderCall,
  store: ProviderLedgerStore = getDataStore(),
) {
  return writeOnce(store, await providerEventKey(call), providerEvent(call));
}
export async function fetchMeteredJson(
  url: string | URL,
  init: RequestInit,
  call: Omit<ProviderCall, "usage" | "outcome" | "finishReason">,
  store: ProviderLedgerStore = getDataStore(),
  transport: typeof fetch = dnsFallbackFetch(fetch, undefined, ["api.deepseek.com"]),
) {
  const reservedNanoCny =
    (call.spendGateEnabled ?? spendEnabled())
      ? worstCallNanoCny(call.endpoint, call.model, init.body)
      : undefined;

  const key = await providerEventKey(call);
  const intentKey = key.replace("provider-usage-events/", "provider-call-intents/");
  // A repeated execution ID cannot issue another paid request, even after abort.
  const share =
    call.attribution?.kind === "system" && call.attribution.operation === "collection"
      ? collectionBudgetShare()
      : 1;
  const reserve = async () => {
    if (reservedNanoCny !== undefined)
      await requireSpendRoom(reservedNanoCny, store, call.startedAt, undefined, share);
    try {
      await store.setJSON(
        intentKey,
        {
          ...providerEvent({ ...call, reservedNanoCny, usage: null, outcome: "in_flight" }),
          budgetGuarded: reservedNanoCny !== undefined,
        },
        { onlyIfNew: true },
      );
    } catch {
      throw Error("PROVIDER_CALL_NOT_RESERVED");
    }
  };
  if (reservedNanoCny !== undefined && store.reserveProviderCall) {
    const { dailySpendCapCny } = await requireSpendRoom(
      reservedNanoCny,
      store,
      call.startedAt,
      undefined,
      share,
    );
    await store.reserveProviderCall(
      intentKey,
      {
        ...providerEvent({ ...call, reservedNanoCny, usage: null, outcome: "in_flight" }),
        budgetGuarded: reservedNanoCny !== undefined,
      },
      reservedNanoCny,
      Math.floor(dailySpendCapCny * 1e9 * share),
    );
  } else if (reservedNanoCny === undefined) await reserve();
  else {
    // All workers share a PostgreSQL-backed claim. Never release before the
    // reservation is durable. No model request holds this critical section.
    let release: (() => Promise<void>) | undefined;
    for (let attempt = 0; attempt < 15 && !release; attempt++) {
      try {
        release = await lockPlanJob(
          store,
          "global-spend",
          shanghaiUsageDate(call.startedAt),
          Date.now(),
          60_000,
        );
      } catch (e) {
        if (!(e instanceof Error) || e.message !== "PLAN_BUSY")
          throw Error("SPEND_LEDGER_UNAVAILABLE");
        if (attempt < 14) await new Promise((r) => setTimeout(r, 100 + attempt * 30));
      }
    }
    if (!release) throw Error("SPEND_LEDGER_UNAVAILABLE");
    try {
      await reserve();
    } finally {
      await release();
    }
  }
  let outcome: ProviderCall["outcome"] = "aborted";
  let payload: Record<string, unknown> = {};
  let status = 0;
  try {
    const response = await transport(url, init);
    status = response.status;
    outcome = response.ok ? "invalid_response" : "http_error";
    const raw = await response.text();
    if (raw.length > 4 * 1024 * 1024) throw Error("FETCH_TOO_LARGE");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw Error("MODEL_RESPONSE_INCOMPATIBLE");
    payload = parsed as Record<string, unknown>;
    outcome = response.ok ? "ok" : "http_error";
    return { status, ok: response.ok, data: payload };
  } catch (error) {
    if (
      init.signal?.aborted ||
      (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name))
    )
      outcome = "aborted";
    throw error;
  } finally {
    const choices = payload.choices as { finish_reason?: string }[] | undefined;
    await recordProviderCall(
      {
        ...call,
        // Only release an explicit pre-inference rejection. Keep uncertain calls reserved.
        reservedNanoCny:
          outcome === "http_error" &&
          [400, 401, 402, 403, 413, 422, 429].includes(status) &&
          payload.error &&
          !payload.usage &&
          !payload.choices &&
          reservedNanoCny !== undefined
            ? 0
            : reservedNanoCny,
        usage: payload.usage ?? null,
        outcome,
        finishReason: choices?.[0]?.finish_reason,
        toolResult: toolResultKind(call.endpoint, payload),
      },
      store,
    );
  }
}

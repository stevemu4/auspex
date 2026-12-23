import { fastModel, planModel } from "../../shared/plan-config.ts";
import { gateAccountCharge } from "../../shared/spend-budget.ts";
import { releaseStoredUsage, reserveStoredUsage } from "../platform-storage";
import { fetchMeteredJson, type CallAttribution } from "../../shared/provider-metering.ts";

type ModelMessage = {
  role: "system" | "user";
  content: string;
};

const DEFAULT_UPSTREAM = "https://api.deepseek.com/v1";
export const fixedModelName = () => planModel(process.env);
export const fastModelName = () => fastModel(process.env);
const REQUEST_TIMEOUT_MS = 105_000;

function fixedEndpoint() {
  const base = process.env.RBB_UPSTREAM?.trim() || DEFAULT_UPSTREAM;
  const parsed = new URL(base);
  if (parsed.protocol !== "https:") {
    throw new Error("固定模型接口必须使用 HTTPS");
  }
  parsed.pathname = `${parsed.pathname.replace(/\/+$/, "")}/chat/completions`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

function dailyLimit() {
  const configured = Number(process.env.RBB_DAILY_LIMIT || 20);
  return Number.isFinite(configured) ? Math.min(Math.max(Math.floor(configured), 1), 1000) : 20;
}

export async function consumeDailyQuota(ownerId: string) {
  const usageDate = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const limit = dailyLimit();
  let reservation: Awaited<ReturnType<typeof reserveStoredUsage>>;
  try {
    reservation = await gateAccountCharge(() => reserveStoredUsage(ownerId, usageDate, limit));
  } catch (error) {
    if (
      error instanceof Error &&
      ["GLOBAL_SPEND_CAP", "SPEND_LEDGER_UNAVAILABLE", "DEEPSEEK_BALANCE_EXHAUSTED"].includes(
        error.message,
      )
    )
      return {
        allowed: false,
        remaining: 0,
        limit,
        usageDate,
        reservation: undefined,
        reason: error.message,
      };
    throw error;
  }
  return {
    reason: undefined as string | undefined,
    allowed: reservation.allowed,
    remaining: Math.max(0, limit - reservation.requestCount),
    limit,
    usageDate,
    reservation: reservation.reservation,
  };
}

export async function refundDailyQuota(
  ownerId: string,
  quota: Awaited<ReturnType<typeof consumeDailyQuota>>,
) {
  if (!quota.allowed || !quota.reservation) throw new Error("MISSING_QUOTA_RESERVATION");
  await releaseStoredUsage(ownerId, quota.usageDate, quota.reservation);
}

export async function callFixedModel({
  attribution,
  messages,
  maxTokens,
  temperature = 0.3,
  jsonOutput = false,
  thinkingMode = "enabled",
  timeoutMs = REQUEST_TIMEOUT_MS,
  modelOverride,
}: {
  attribution: CallAttribution;
  messages: ModelMessage[];
  maxTokens: number;
  temperature?: number;
  jsonOutput?: boolean;
  thinkingMode?: "enabled" | "disabled";
  timeoutMs?: number;
  modelOverride?: string;
}) {
  const key = process.env.RBB_KEY?.trim();
  if (!key) throw new Error("MODEL_NOT_CONFIGURED");

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.min(Math.max(timeoutMs, 10_000), REQUEST_TIMEOUT_MS),
  );

  try {
    const model = modelOverride?.trim() || fixedModelName();
    const sendThinkingOption =
      model.startsWith("deepseek-v4") ||
      (model === "deepseek-flash" && thinkingMode === "disabled");
    const startedAt = Date.now();
    const upstream = await fetchMeteredJson(
      fixedEndpoint(),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: Math.min(Math.max(maxTokens, 512), 8192),
          stream: false,
          ...(jsonOutput ? { response_format: { type: "json_object" } } : {}),
          ...(sendThinkingOption
            ? {
                thinking: { type: thinkingMode },
                ...(thinkingMode === "enabled" ? { reasoning_effort: "high" } : {}),
              }
            : {}),
        }),
        signal: controller.signal,
      },
      {
        provider: "deepseek",
        endpoint: "/chat/completions",
        model,
        startedAt,
        requestKey: `interactive:${crypto.randomUUID()}`,
        attribution,
      },
    );
    const data = upstream.data;

    if (!upstream.ok) {
      const message =
        typeof data.error === "object" && data.error && "message" in data.error
          ? String((data.error as { message?: unknown }).message || "公共模型请求失败")
          : "公共模型请求失败";
      throw new Error(`UPSTREAM_${upstream.status}:${message}`);
    }

    const choices = Array.isArray(data.choices)
      ? (data.choices as Array<{ message?: { content?: unknown } }>)
      : [];
    const content = choices[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("MODEL_RESPONSE_INCOMPATIBLE");
    }
    return content;
  } finally {
    clearTimeout(timeout);
  }
}

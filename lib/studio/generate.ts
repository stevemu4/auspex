import { randomUUID } from "node:crypto";
import { atomicBlobStore } from "../../shared/atomic-blob-store.ts";
import {
  normalizeModelTokenUsage,
  providerEventKey,
  type ProviderCallEvent,
  type ProviderLedgerStore,
} from "../../shared/provider-metering.ts";
import { readSpendSettings } from "../../shared/spend-budget.ts";
import type { ObjectStore } from "../archive/repository.ts";
import type { Config } from "./settings.ts";
import { postProvider } from "./transport.ts";
export const uuid = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
type Parent = { response: string; revision: string; context: number };
type Part = { type?: string; text?: string; refusal?: string };
type Item = { type?: string; content?: Part[]; result?: string };
import { studioEstimate } from "./pricing.ts";
export const imageKey = (owner: string, id: string) => `studio-images/${owner}/${id}.png`;
export async function generate(
  store: ObjectStore,
  owner: string,
  c: Config,
  input: Record<string, unknown>,
  ledger: ProviderLedgerStore = atomicBlobStore(),
  send = postProvider,
) {
  const { model, output, effort, parent, prompt, requestId } = input;
  if (!c.enabled || input.revision !== c.revision) throw Error("VERSION_CONFLICT");
  if (
    typeof prompt !== "string" ||
    !prompt.trim() ||
    prompt.length > 4000 ||
    !uuid(requestId) ||
    !(model === "gpt-6.2-sol" || model === "gpt-6.2-astra") ||
    !(output === "text" || output === "image" || output === "auto") ||
    typeof effort !== "string" ||
    !["low", "medium", "high", "xhigh", "max"].includes(effort)
  )
    throw Error("INVALID_FIELDS");
  const turns = "collection-v1/_studio/users/" + owner + "/turns/";
  const prior = uuid(parent) ? await store.get<Parent>(turns + parent) : null;
  if (parent && (!prior || prior.revision !== c.revision || !prior.response))
    throw Error("STUDIO_CONTEXT");
  const actualModel = model === "gpt-6.2-sol" ? c.sol : c.astra;
  const inputBound = (prior?.context ?? 0) + Buffer.byteLength(prompt) + 1024;
  if (inputBound > 64000) throw Error("STUDIO_CONTEXT");
  const tool = output !== "text";
  const args = {
    model: actualModel,
    input: prompt,
    store: true,
    reasoning: { effort },
    max_output_tokens: 2048,
    ...(prior ? { previous_response_id: prior.response } : {}),
    ...(tool
      ? {
          tools: [
            {
              type: "image_generation",
              model: c.imageModel,
              quality: "low",
              size: "1024x1024",
              output_format: "png",
            },
          ],
          max_tool_calls: 1,
        }
      : {}),
    ...(output === "image" ? { tool_choice: { type: "image_generation" } } : {}),
  };
  const now = Date.now(),
    requestKey = "studio:" + owner + ":" + requestId;
  const eventKey = await providerEventKey({ requestKey, startedAt: now });
  const { dailySpendCapCny } = await readSpendSettings(ledger);
  // Use the more expensive configured default tier for reservations. Unknown tariffs retain a full day reservation.
  const official =
    c.baseUrl === "https://api.openai.com/v1" &&
    ["gpt-6.2-sol", "gpt-6.2-astra"].includes(actualModel) &&
    (!tool || c.imageModel === "gpt-image-2.5-flare");
  const scale = 8000; // USD per million tokens to nanoyuan at a conservative budget rate of 8 CNY/USD.
  const reserve = official
    ? Math.ceil(scale * (inputBound * 8 + 2048 * 40)) + (tool ? 2e9 : 0)
    : dailySpendCapCny * 1e9;
  const usage = normalizeModelTokenUsage(null);
  const event: ProviderCallEvent = {
    schema: 2,
    budgetGuarded: true,
    call: {
      provider: "openai",
      attribution: { kind: "account", accountId: owner, operation: "studio" },
      endpoint: "/v1/responses",
      model: actualModel,
      startedAt: now,
      requestKey,
      outcome: "in_flight",
    },
    studio: { ...usage, requests: 1, images: 0, mode: output, unpricedNanoCny: reserve },
    deepseek: { requests: 0, unpricedNanoCny: reserve },
  };
  if (!ledger.reserveProviderCall) throw Error("SPEND_LEDGER_UNAVAILABLE");
  await ledger.reserveProviderCall(
    eventKey.replace("provider-usage-events/", "provider-call-intents/"),
    event,
    reserve,
    dailySpendCapCny * 1e9,
  );
  let retained = reserve;
  try {
    event.call.outcome = "aborted";
    const res = await send(c.baseUrl, c.key, args).catch(() => {
      throw Error("STUDIO_NETWORK");
    });
    event.call.outcome = res.ok ? "invalid_response" : "http_error";
    if (!res.ok) {
      const error = (await res.json().catch(() => ({})))?.error;
      if ([400, 401, 403, 404, 422, 429].includes(res.status)) retained = 0;
      const detail =
        typeof error?.code === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(error.code)
          ? error.code
          : "";
      throw Error("STUDIO_HTTP_" + res.status + (detail ? "_" + detail : ""));
    }
    const d = await res.json(),
      items: Item[] = Array.isArray(d.output) ? d.output : [];
    const tokens = normalizeModelTokenUsage(d.usage);
    const images = items
      .filter((i) => i.type === "image_generation_call" && typeof i.result === "string")
      .map((i) => Buffer.from(i.result!, "base64"));
    if (
      images.length > 1 ||
      images.some((b) => b.length < 24 || b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
    )
      throw Error("MODEL_SCHEMA");
    Object.assign(event.studio!, tokens, { images: images.length });
    if (official && tokens.usageReported && !images.length)
      retained = Math.ceil(
        scale *
          (tokens.promptTokens * (actualModel.endsWith("sol") ? 2 : 8) +
            tokens.completionTokens * (actualModel.endsWith("sol") ? 10 : 40)),
      );
    if (tokens.usageReported) {
      event.studio!.estimateNanoCny = studioEstimate(
        c,
        actualModel,
        tokens.promptTokens,
        tokens.completionTokens,
        images.length,
        model === "gpt-6.2-astra" ? "astra" : "sol",
      );
    }
    const reply = items
      .filter((i) => i.type === "message")
      .flatMap((i) => i.content ?? [])
      .map((p) => p.text || p.refusal || "")
      .join("\n");
    if (
      d.status !== "completed" ||
      (!reply && !images.length) ||
      (output === "image" && !images.length) ||
      typeof d.id !== "string"
    )
      throw Error("MODEL_SCHEMA");
    const turnId = randomUUID(),
      ids: string[] = [];
    for (const bytes of images) {
      const id = randomUUID();
      await store.binaryPut(imageKey(owner, id), Uint8Array.from(bytes).buffer);
      ids.push(id);
    }
    await store.put(
      turns + turnId,
      {
        response: d.id,
        revision: c.revision,
        context: tokens.usageReported
          ? tokens.totalTokens + (images.length ? 4096 : 0)
          : inputBound + 2048 + (images.length ? 4096 : 0),
      },
      true,
    );
    event.call.outcome = "ok";
    return { turnId, images: ids, actualModel, revision: c.revision, reply };
  } finally {
    event.studio!.unpricedNanoCny = retained;
    event.deepseek!.unpricedNanoCny = retained;
    await ledger.setJSON(eventKey, event, { onlyIfNew: true });
  }
}

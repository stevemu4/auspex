import { linkSectionInputs } from "../../shared/section-references.ts";
import { BRIEF_CORE_PROMPT, BRIEF_SYSTEM_PROMPT } from "../../shared/brief-prompt.ts";
import { hashPlanInput, verifyPlanAgentTicket } from "../../shared/agent-ticket.ts";
import { fetchMeteredJson, type ProviderLedgerStore } from "../../shared/provider-metering.ts";
import {
  planDataStore,
  readPlanJob,
  savePlanJob,
  lockPlanJob,
  claimPlanExecution,
  completePlanJob,
} from "../../shared/plan-execution.ts";

type AgentContext = {
  dataStore?: ProviderLedgerStore;
  executionKey?: string;
  accountId?: string;
  conversation_id?: string;
  request: {
    body?: Record<string, unknown>;
    headers?: Headers | Record<string, string | string[] | undefined>;
    signal?: AbortSignal;
  };
  env: Record<string, string | undefined>;
  store: {
    getMessages: (options: Record<string, unknown>) => Promise<unknown[]>;
    appendMessage: (options: Record<string, unknown>) => Promise<unknown>;
  };
  tracer?: {
    setAttributes?: (attributes: Record<string, unknown>) => void;
  };
};

type CheckpointStage = "foundation" | "strategy" | "activation" | "final";
type Checkpoint = {
  stage: CheckpointStage;
  content: string;
  savedAt: string;
};

const CHECKPOINT_PREFIX = "AUSPEX_PLAN_CHECKPOINT_V1:";
const encoder = new TextEncoder();
const STAGE_TIMEOUT_MS = 220_000;
const MAX_INPUT_CHARS = 80_000;
const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

function sendEvent(
  controller: ReadableStreamDefaultController<Uint8Array>,
  event: string,
  data: Record<string, unknown>,
) {
  controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
}

function errorResponse(message: string, status: number, code: string) {
  return new Response(JSON.stringify({ error: message, code }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function headerValue(
  headers: Headers | Record<string, string | string[] | undefined> | undefined,
  name: string,
) {
  if (!headers) return "";
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) || "";
  }
  const entry = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === name.toLowerCase(),
  )?.[1];
  return Array.isArray(entry) ? entry[0] || "" : entry || "";
}

function bearerToken(headers: Headers | Record<string, string | string[] | undefined> | undefined) {
  const authorization = headerValue(headers, "authorization");
  return authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
}

function agentSecret(env: Record<string, string | undefined>) {
  return env.RBB_AGENT_SECRET?.trim() || env.RBB_KEY?.trim() || "";
}

function upstreamEndpoint(env: Record<string, string | undefined>) {
  const base = env.RBB_UPSTREAM?.trim() || "https://api.deepseek.com/v1";
  const parsed = new URL(base);
  if (parsed.protocol !== "https:") {
    throw new Error("固定模型接口必须使用 HTTPS");
  }
  parsed.pathname = `${parsed.pathname.replace(/\/+$/, "")}/chat/completions`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

function contentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) =>
        item && typeof item === "object" && "text" in item
          ? String((item as { text?: unknown }).text || "")
          : "",
      )
      .filter(Boolean)
      .join("\n");
  }
  if (content && typeof content === "object" && "content" in content) {
    return contentToText((content as { content?: unknown }).content);
  }
  return "";
}

function parseCheckpoint(content: string) {
  if (!content.startsWith(CHECKPOINT_PREFIX)) return null;
  try {
    const checkpoint = JSON.parse(content.slice(CHECKPOINT_PREFIX.length)) as Checkpoint;
    if (
      (checkpoint.stage === "foundation" ||
        checkpoint.stage === "strategy" ||
        checkpoint.stage === "activation" ||
        checkpoint.stage === "final") &&
      typeof checkpoint.content === "string"
    ) {
      return checkpoint;
    }
  } catch {
    // Ignore a damaged checkpoint and rebuild that stage.
  }
  return null;
}

async function loadCheckpoints(context: AgentContext, conversationId: string) {
  const messages = await context.store.getMessages({
    conversationId,
    limit: 20,
    order: "asc",
  });
  const checkpoints = new Map<CheckpointStage, Checkpoint>();
  for (const message of messages || []) {
    const content = contentToText(
      message && typeof message === "object" && "content" in message
        ? (message as { content?: unknown }).content
        : "",
    );
    const checkpoint = parseCheckpoint(content);
    if (checkpoint) checkpoints.set(checkpoint.stage, checkpoint);
  }
  return checkpoints;
}

async function saveCheckpoint(
  context: AgentContext,
  conversationId: string,
  checkpoint: Checkpoint,
) {
  await context.store.appendMessage({
    conversationId,
    role: "assistant",
    content: `${CHECKPOINT_PREFIX}${JSON.stringify(checkpoint)}`,
    metadata: {
      kind: "auspex_plan_checkpoint",
      stage: checkpoint.stage,
    },
  });
}

function parseJsonObject(raw: string) {
  const clean = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  const parsed = JSON.parse(
    start >= 0 && end >= 0 ? clean.slice(start, end + 1) : clean,
  ) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("STAGE_INVALID_JSON");
  }
  return JSON.stringify(parsed);
}

function combinedSignal(requestSignal?: AbortSignal) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STAGE_TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  requestSignal?.addEventListener("abort", forwardAbort, { once: true });
  if (requestSignal?.aborted) controller.abort();
  return {
    signal: controller.signal,
    clear() {
      clearTimeout(timeout);
      requestSignal?.removeEventListener("abort", forwardAbort);
    },
  };
}

async function callModel({
  context,
  system,
  user,
  maxTokens,
  thinkingMode,
}: {
  context: AgentContext;
  system: string;
  user: string;
  maxTokens: number;
  thinkingMode: "enabled" | "disabled";
}) {
  const key = context.env.RBB_KEY?.trim();
  if (!key) throw new Error("MODEL_NOT_CONFIGURED");
  const model = context.env.RBB_MODEL?.trim() || "deepseek-v4-pro";
  const startedAt = Date.now();
  const abort = combinedSignal(context.request.signal);

  try {
    const response = await fetchMeteredJson(
      upstreamEndpoint(context.env),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          temperature: 0.25,
          max_tokens: maxTokens,
          stream: false,
          ...(model.startsWith("deepseek-v4")
            ? {
                thinking: { type: thinkingMode },
                ...(thinkingMode === "enabled" ? { reasoning_effort: "high" } : {}),
              }
            : {}),
        }),
        signal: abort.signal,
      },
      {
        provider: "deepseek",
        endpoint: "/chat/completions",
        model,
        startedAt,
        requestKey: `${context.executionKey}:call:${crypto.randomUUID()}`,
        attribution: { kind: "account", accountId: context.accountId!, operation: "brief" },
        spendGateEnabled: context.env.AUSPEX_SPEND_GATE_ENABLED === "true",
        unpricedCallCny: context.env.AUSPEX_UNPRICED_CALL_CNY,
      },
      context.dataStore,
    );
    const payload = response.data;
    if (!response.ok) throw new Error(`UPSTREAM_${response.status}`);
    const choices = Array.isArray(payload.choices)
      ? (payload.choices as Array<{ message?: { content?: unknown } }>)
      : [];
    const content = choices[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("MODEL_RESPONSE_INCOMPATIBLE");
    }
    return content;
  } finally {
    abort.clear();
  }
}

function isJsonStructureError(error: unknown) {
  return (
    error instanceof SyntaxError ||
    (error instanceof Error && error.message === "STAGE_INVALID_JSON")
  );
}

async function callJsonStage({
  context,
  system,
  user,
  maxTokens,
  thinkingMode,
}: {
  context: AgentContext;
  system: string;
  user: string;
  maxTokens: number;
  thinkingMode: "enabled" | "disabled";
}) {
  const raw = await callModel({
    context,
    system,
    user,
    maxTokens,
    thinkingMode,
  });
  try {
    return parseJsonObject(raw);
  } catch (error) {
    if (!isJsonStructureError(error)) throw error;
  }

  // A long reasoning response can occasionally end before its closing JSON
  // braces. Rebuild only the current unsaved stage in a concise mode; earlier
  // checkpoints and the task quota remain untouched.
  const repaired = await callModel({
    context,
    system,
    user: `${user}

## 自动结构修复
上一轮阶段草稿未形成完整 JSON。请重新输出一份更精简的完整 JSON：
- 只保留上述要求的字段；
- 每个数组最多 5 项，每项使用简洁短句；
- 不要输出解释、Markdown 或代码围栏；
- 必须闭合所有对象与数组。`,
    maxTokens,
    thinkingMode: "disabled",
  });
  return parseJsonObject(repaired);
}

function foundationPrompt(evidence: string) {
  return `${evidence}

## 当前内部阶段：事实底座
只为后续方案重建生成内部 JSON 草稿，不要输出最终方案。
输出字段：
- project_snapshot
- business_objectives（2-4 个候选并排序）
- product_market_insights
- audience_insights
- opportunity_hypotheses
- evidence_conflicts
- unknowns

所有事实必须能追溯到输入证据；年份冲突必须显式保留。只输出 JSON。`;
}

function strategyPrompt(evidence: string, foundation: string) {
  return `${evidence}

## 已保存的事实底座
${foundation}

## 当前内部阶段：策略推导
基于证据和事实底座生成内部 JSON 草稿，不要改写基础事实，不要输出最终方案。
输出字段：
- strategy_architecture
- section_drafts（对应 01-06）
- narrative_options
- rejected_hypotheses
- confidence_notes

每个推断继续标注推定、推测或臆测。只输出 JSON。`;
}

function activationPrompt(evidence: string, foundation: string, strategy: string) {
  return `${evidence}

## 已保存的事实底座
${foundation}

## 已保存的策略推导
${strategy}

## 当前内部阶段：执行与证据审计
生成内部 JSON 草稿，不要输出最终方案。
输出字段：
- section_drafts（对应 07-09）
- audience_segments
- rollout
- activation_modules
- coherence
- signal_noise
- hidden_flags
- intel_value

无法从时间线推导传播阶段时 rollout 必须为空数组。只输出 JSON。`;
}

function finalPrompt(evidence: string, foundation: string, strategy: string, activation: string) {
  return `${evidence}

## 内部检查点：事实底座
${foundation}

## 内部检查点：策略推导
${strategy}

## 内部检查点：执行与审计
${activation}

每章 evidence 优先逐字摘录输入中可唯一定位的短语。现在把三个内部检查点组装成最终方案。检查点只是推导草稿，不是新的外部证据；如与原始证据冲突，以原始证据和时间锚点为准。`;
}

function phase(
  controller: ReadableStreamDefaultController<Uint8Array>,
  id: string,
  progress: number,
  label: string,
  resumed: boolean,
) {
  sendEvent(controller, "phase", { id, progress, label, resumed });
}

export async function onRequest(context: AgentContext) {
  const body = context.request.body || {};
  const jobId = typeof body.jobId === "string" ? body.jobId : "";
  const userMessage = typeof body.userMessage === "string" ? body.userMessage.trim() : "";
  const conversationId = context.conversation_id || "";
  const ticket = await verifyPlanAgentTicket(
    bearerToken(context.request.headers),
    agentSecret(context.env),
  );

  if (!ticket) {
    return errorResponse("方案任务票据无效或已过期", 401, "TASK_TICKET_INVALID");
  }
  if (ticket.jobId !== jobId) {
    return errorResponse("方案任务编号不匹配", 403, "TASK_JOB_MISMATCH");
  }
  if (ticket.conversationId !== conversationId) {
    return errorResponse("方案任务会话不匹配", 403, "TASK_CONVERSATION_MISMATCH");
  }
  if (userMessage.length === 0) {
    return errorResponse("方案证据为空", 400, "TASK_INPUT_EMPTY");
  }
  if (userMessage.length > MAX_INPUT_CHARS) {
    return errorResponse("方案证据超过当前任务可处理长度", 413, "TASK_INPUT_TOO_LARGE");
  }
  if ((await hashPlanInput(userMessage)) !== ticket.inputHash) {
    return errorResponse("方案任务与当前证据不匹配", 403, "TASK_INPUT_MISMATCH");
  }

  const dataStore = context.dataStore || planDataStore(context.env);
  let release: () => Promise<void>;
  try {
    release = await lockPlanJob(dataStore, ticket.ownerId, jobId);
  } catch {
    return errorResponse("方案任务正在执行或暂时无法锁定", 409, "PLAN_BUSY");
  }
  let job;
  try {
    job = await readPlanJob(dataStore, ticket.ownerId, jobId);
    if (!job || job.conversationId !== conversationId || job.inputHash !== ticket.inputHash)
      throw Error("PLAN_SESSION_REPLACED");
    const execution = job.status === "completed" ? 0 : await claimPlanExecution(dataStore, job);
    context = {
      ...context,
      dataStore,
      executionKey: `plan:${jobId}:${conversationId}:${execution}`,
      accountId: ticket.ownerId,
    };
    if (job.status !== "completed")
      await savePlanJob(dataStore, {
        ...job,
        status: "running",
        updatedAt: new Date().toISOString(),
      });
  } catch (error) {
    await release();
    const limited = error instanceof Error && error.message === "PLAN_RESUME_LIMIT";
    return errorResponse(
      limited
        ? "本次会话续跑次数已用完，请重新初始化任务（会消耗账号额度）"
        : "方案会话已失效，请刷新后重试",
      limited ? 429 : 409,
      limited ? "PLAN_RESUME_LIMIT" : "PLAN_SESSION_REPLACED",
    );
  }
  const activeJob = job;
  context.tracer?.setAttributes?.({
    "auspex.job_id": jobId,
    "auspex.owner_id": ticket.ownerId,
    "auspex.input_length": userMessage.length,
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let finalized = activeJob.status === "completed";
      let currentStage: CheckpointStage | "preparing" = "preparing";
      const heartbeat = setInterval(() => {
        sendEvent(controller, "heartbeat", {
          stage: currentStage,
          at: new Date().toISOString(),
        });
      }, 15_000);

      try {
        const checkpoints = await loadCheckpoints(context, conversationId);
        if (activeJob.status === "completed" && !checkpoints.has("final"))
          throw Error("PLAN_CHECKPOINT_UNAVAILABLE");
        phase(
          controller,
          "preparing",
          6,
          checkpoints.size ? "正在读取上次生成检查点" : "正在校准证据与事实边界",
          checkpoints.size > 0,
        );

        let foundation = checkpoints.get("foundation")?.content;
        if (!foundation) {
          currentStage = "foundation";
          phase(controller, "foundation", 18, "正在建立事实底座与目标候选", false);
          foundation = await callJsonStage({
            context: { ...context, executionKey: context.executionKey + ":foundation" },
            system: BRIEF_CORE_PROMPT,
            user: foundationPrompt(userMessage),
            maxTokens: 4096,
            thinkingMode: "enabled",
          });
          await saveCheckpoint(context, conversationId, {
            stage: "foundation",
            content: foundation,
            savedAt: new Date().toISOString(),
          });
          sendEvent(controller, "checkpoint", {
            stage: "foundation",
            progress: 38,
          });
        } else {
          sendEvent(controller, "checkpoint", {
            stage: "foundation",
            progress: 38,
            restored: true,
          });
        }

        let strategy = checkpoints.get("strategy")?.content;
        if (!strategy) {
          currentStage = "strategy";
          phase(controller, "strategy", 43, "正在推导机会点与策略主线", false);
          strategy = await callJsonStage({
            context: { ...context, executionKey: context.executionKey + ":strategy" },
            system: BRIEF_CORE_PROMPT,
            user: strategyPrompt(userMessage, foundation),
            maxTokens: 5000,
            thinkingMode: "enabled",
          });
          await saveCheckpoint(context, conversationId, {
            stage: "strategy",
            content: strategy,
            savedAt: new Date().toISOString(),
          });
          sendEvent(controller, "checkpoint", {
            stage: "strategy",
            progress: 64,
          });
        } else {
          sendEvent(controller, "checkpoint", {
            stage: "strategy",
            progress: 64,
            restored: true,
          });
        }

        let activation = checkpoints.get("activation")?.content;
        if (!activation) {
          currentStage = "activation";
          phase(controller, "activation", 69, "正在重建玩法、传播与证据审计", false);
          activation = await callJsonStage({
            context: { ...context, executionKey: context.executionKey + ":activation" },
            system: BRIEF_CORE_PROMPT,
            user: activationPrompt(userMessage, foundation, strategy),
            maxTokens: 5000,
            thinkingMode: "enabled",
          });
          await saveCheckpoint(context, conversationId, {
            stage: "activation",
            content: activation,
            savedAt: new Date().toISOString(),
          });
          sendEvent(controller, "checkpoint", {
            stage: "activation",
            progress: 84,
          });
        } else {
          sendEvent(controller, "checkpoint", {
            stage: "activation",
            progress: 84,
            restored: true,
          });
        }

        let final = checkpoints.get("final")?.content;
        if (!final) {
          currentStage = "final";
          phase(controller, "validating", 89, "正在组装完整方案并校验结构", false);
          final = await callJsonStage({
            context: { ...context, executionKey: context.executionKey + ":final" },
            system: BRIEF_SYSTEM_PROMPT,
            user: finalPrompt(userMessage, foundation, strategy, activation),
            maxTokens: 8192,
            thinkingMode: "disabled",
          });
          const parsedFinal = JSON.parse(final) as { sections?: unknown };
          if (!Array.isArray(parsedFinal.sections)) {
            throw new Error("FINAL_SECTIONS_MISSING");
          }
          linkSectionInputs(parsedFinal.sections, userMessage);
          final = JSON.stringify(parsedFinal);
          await saveCheckpoint(context, conversationId, {
            stage: "final",
            content: final,
            savedAt: new Date().toISOString(),
          });
        } else {
          phase(controller, "validating", 94, "正在恢复已完成的方案结果", true);
        }

        await completePlanJob(dataStore, activeJob, final);
        finalized = true;
        sendEvent(controller, "result", { content: final, progress: 98 });
        sendEvent(controller, "done", { completed: true });
      } catch (caught) {
        if (!finalized)
          await savePlanJob(dataStore, {
            ...activeJob,
            status: "failed",
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        const error = caught instanceof Error ? caught : new Error(String(caught));
        const timedOut = error.name === "AbortError" || context.request.signal?.aborted;
        sendEvent(controller, "error", {
          message: timedOut
            ? "当前阶段运行超时，已保存此前完成的阶段"
            : error.message.startsWith("UPSTREAM_")
              ? "模型服务暂时不可用，已保存此前完成的阶段"
              : "方案任务在当前阶段中断，已保存此前完成的阶段",
          code: timedOut ? "AGENT_STAGE_TIMEOUT" : "AGENT_STAGE_FAILED",
          stage: currentStage,
          retryable: true,
        });
        sendEvent(controller, "done", { completed: false });
      } finally {
        clearInterval(heartbeat);
        await release().catch(() => {});
        controller.close();
      }
    },
  });

  return new Response(stream, { status: 200, headers: SSE_HEADERS });
}

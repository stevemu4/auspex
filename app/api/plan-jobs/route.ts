import { assertSameOrigin } from "../../../lib/archive/origin";
import { planSigningSecret } from "../../../shared/plan-config.ts";
import {
  createPaidPlanJob,
  planDataStore,
  restartPaidPlanJob,
} from "../../../shared/plan-execution.ts";
import { NextResponse } from "next/server";
import { getCurrentUser } from "../../app-auth";
import { getStoredPlanJob, putStoredPlanJob, type StoredPlanJob } from "../../platform-storage";
import { consumeDailyQuota, refundDailyQuota } from "../model-service";
import {
  hashPlanInput,
  signPlanAgentTicket,
  type PlanAgentTicket,
} from "../../../shared/agent-ticket";

const JOB_ID_PATTERN = /^job_[A-Za-z0-9_-]{16,40}$/;
const INPUT_HASH_PATTERN = /^[a-f0-9]{64}$/;
const TICKET_LIFETIME_MS = 20 * 60 * 1000;
const MAX_INPUT_CHARS = 80_000;

type CreateJobBody = {
  inputHash?: unknown;
  userMessage?: unknown;
  createJobId?: unknown;
  resumeJobId?: unknown;
  restartJobId?: unknown;
};

type UpdateJobBody = {
  jobId?: unknown;
  status?: unknown;
};

function randomId(prefix: "job_" | "plan_") {
  return `${prefix}${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
}

async function issueTicket(job: StoredPlanJob) {
  const secret = planSigningSecret(process.env);
  if (!secret) throw new Error("PLAN_AGENT_NOT_CONFIGURED");
  const payload: PlanAgentTicket = {
    version: 1,
    jobId: job.jobId,
    conversationId: job.conversationId,
    ownerId: job.ownerId,
    inputHash: job.inputHash,
    expiresAt: Date.now() + TICKET_LIFETIME_MS,
  };
  return signPlanAgentTicket(payload, secret);
}

function publicJob(job: StoredPlanJob, token: string, resumed: boolean) {
  return {
    jobId: job.jobId,
    conversationId: job.conversationId,
    status: job.status,
    token,
    resumed,
    inputHash: job.inputHash,
  };
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "跨站请求已被拒绝" }, { status: 403 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "请先登录 AUSPEX" }, { status: 401 });
  }

  if (!planSigningSecret(process.env))
    return NextResponse.json({ error: "方案签名未配置，请联系管理员" }, { status: 503 });
  let body: CreateJobBody;
  try {
    body = (await request.json()) as CreateJobBody;
  } catch {
    return NextResponse.json({ error: "请求内容无效" }, { status: 400 });
  }

  const userMessage = typeof body.userMessage === "string" ? body.userMessage : "";
  const serverInputHash =
    userMessage.trim() && userMessage.length <= MAX_INPUT_CHARS
      ? await hashPlanInput(userMessage)
      : "";
  // Temporary compatibility for already-open browser assets. New clients send
  // the full message and only the server-computed hash is authoritative.
  const legacyInputHash = typeof body.inputHash === "string" ? body.inputHash : "";
  const inputHash = serverInputHash || legacyInputHash;
  if (!INPUT_HASH_PATTERN.test(inputHash)) {
    return NextResponse.json(
      {
        error:
          userMessage.length > MAX_INPUT_CHARS
            ? "方案证据超过当前任务可处理长度"
            : "方案输入内容无效",
      },
      { status: userMessage.length > MAX_INPUT_CHARS ? 413 : 400 },
    );
  }

  const resumeJobId =
    typeof body.resumeJobId === "string" && JOB_ID_PATTERN.test(body.resumeJobId)
      ? body.resumeJobId
      : "";
  const restartJobId =
    typeof body.restartJobId === "string" && JOB_ID_PATTERN.test(body.restartJobId)
      ? body.restartJobId
      : "";

  if (
    (body.resumeJobId !== undefined && !resumeJobId) ||
    (body.restartJobId !== undefined && !restartJobId) ||
    [body.resumeJobId, body.createJobId, body.restartJobId].filter((x) => x !== undefined).length >
      1
  )
    return NextResponse.json({ error: "任务编号无效" }, { status: 400 });
  if (restartJobId) {
    try {
      const { job, token } = await restartPaidPlanJob(
        planDataStore(),
        user.id,
        restartJobId,
        inputHash,
        () => consumeDailyQuota(user.id),
        (quota) => refundDailyQuota(user.id, quota),
        issueTicket,
      );
      return NextResponse.json({ ...publicJob(job, token, false), restarted: true });
    } catch (error) {
      const code = error instanceof Error ? error.message : "PLAN_UNAVAILABLE";
      const status =
        code === "PLAN_BUSY"
          ? 409
          : ["PLAN_QUOTA_EXHAUSTED", "GLOBAL_SPEND_CAP"].includes(code)
            ? 429
            : code === "PLAN_NOT_RESTARTABLE"
              ? 404
              : 503;
      return NextResponse.json(
        {
          error:
            code === "GLOBAL_SPEND_CAP"
              ? "今日全站模型预算已用完"
              : status === 429
                ? "今天的公共模型额度已用完，请明天再试"
                : status === 409
                  ? "方案正在执行，请稍后重试"
                  : "暂时无法重启方案任务，请刷新后重试",
          code,
        },
        { status },
      );
    }
  }

  if (resumeJobId) {
    const existing = await getStoredPlanJob(user.id, resumeJobId);
    if (!existing || existing.inputHash !== inputHash) {
      return NextResponse.json({ error: "没有找到可继续的方案任务" }, { status: 404 });
    }
    return NextResponse.json(publicJob(existing, await issueTicket(existing), true));
  }

  if (body.createJobId !== undefined) {
    if (
      typeof body.createJobId !== "string" ||
      !JOB_ID_PATTERN.test(body.createJobId) ||
      !serverInputHash
    )
      return NextResponse.json({ error: "任务编号或输入无效" }, { status: 400 });
    const now = new Date().toISOString();
    try {
      const result = await createPaidPlanJob(
        planDataStore(),
        {
          jobId: body.createJobId,
          conversationId: randomId("plan_"),
          ownerId: user.id,
          inputHash,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        },
        () => consumeDailyQuota(user.id),
        issueTicket,
      );
      return NextResponse.json(publicJob(result.job, result.token, result.resumed), {
        status: result.resumed ? 200 : 201,
      });
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      const errors: Record<string, [number, string]> = {
        PLAN_INPUT_CHANGED: [409, "输入已变更，请放弃旧任务后重新创建"],
        PLAN_BUSY: [409, "任务正在创建，请稍后重试"],
        PLAN_USAGE_UNKNOWN: [409, "上次用量状态待核，已停止自动重试"],
        PLAN_QUOTA_EXHAUSTED: [429, "今天的公共模型额度已用完"],
        GLOBAL_SPEND_CAP: [429, "今日全站模型预算已用完"],
      };
      const [status, error] = errors[reason] || [503, "暂时无法创建方案任务，请用原请求重试"];
      return NextResponse.json({ error }, { status });
    }
  }
  const quota = await consumeDailyQuota(user.id);
  if (!quota.allowed) {
    return NextResponse.json(
      {
        code: quota.reason,
        error:
          quota.reason === "GLOBAL_SPEND_CAP"
            ? "今日全站模型预算已用完"
            : quota.reason
              ? "模型计量或余额暂不可用，请稍后重试"
              : `今天的公共模型额度已用完（每账号 ${quota.limit} 次），请明天再试`,
      },
      { status: quota.reason === "SPEND_LEDGER_UNAVAILABLE" ? 503 : 429 },
    );
  }

  const now = new Date().toISOString();
  const job: StoredPlanJob = {
    jobId: randomId("job_"),
    ownerId: user.id,
    conversationId: randomId("plan_"),
    inputHash,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  try {
    await putStoredPlanJob(job);
    return NextResponse.json(publicJob(job, await issueTicket(job), false), { status: 201 });
  } catch (error) {
    console.error("Failed to create plan job", error);
    await refundDailyQuota(user.id, quota).catch((refundError) => {
      console.error("Failed to refund plan job quota", refundError);
    });
    return NextResponse.json({ error: "暂时无法创建方案任务，请稍后重试" }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "跨站请求已被拒绝" }, { status: 403 });
  }
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "请先登录 AUSPEX" }, { status: 401 });
  }

  let body: UpdateJobBody;
  try {
    body = (await request.json()) as UpdateJobBody;
  } catch {
    return NextResponse.json({ error: "请求内容无效" }, { status: 400 });
  }

  const jobId = typeof body.jobId === "string" ? body.jobId : "";
  const status =
    body.status === "running" || body.status === "completed" || body.status === "failed"
      ? body.status
      : null;
  if (!JOB_ID_PATTERN.test(jobId) || !status) {
    return NextResponse.json({ error: "任务状态无效" }, { status: 400 });
  }

  const existing = await getStoredPlanJob(user.id, jobId);
  if (!existing) {
    return NextResponse.json({ error: "方案任务不存在" }, { status: 404 });
  }

  // Older clients may still report progress. It is advisory only: neither a
  // browser "completed" nor a later "failed" may alter authoritative state.
  return NextResponse.json({ ok: true, status: existing.status });
}

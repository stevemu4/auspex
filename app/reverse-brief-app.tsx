"use client";

import { historyQueue } from "./workbench/pending-history";
import dynamic from "next/dynamic";
import { useGenerationState } from "./workbench/use-generation-state";
import { EmptyState, LoadingState } from "./workbench/task-state";
import { CONFIDENCE_LABEL } from "./workbench/types";
import type {
  FormState,
  BriefResult,
  HistoryEntry,
  ResearchResult,
  EvidenceField,
  PlanJob,
  PendingPlanJob,
  AgentEvent,
} from "./workbench/types";
const ResultView = dynamic(() =>
  import("./workbench/result-view").then((module) => module.ResultView),
);
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SiteHeader } from "./archive-ui/site-chrome";
import { PlanArchiveDialog, savePlanToCase } from "./workbench-archive";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  briefDocumentTitle,
  buildBriefMarkdown,
  buildPrintableDocument,
  markdownToRichHtml,
  sanitizeDocumentFilename,
} from "./export-document";
import {
  buildTemporalEvidenceBlock,
  deriveTemporalContext,
  normalizeTimelineYear,
  validateTemporalResult,
} from "./temporal-facts";
import { prepareResearchMerge } from "./research-form-merge";
import { hashPlanInput } from "../shared/agent-ticket";
import { readAgentHttpError } from "../shared/agent-http-error";

class PlanAgentError extends Error {
  code: string;
  retryable: boolean;

  constructor(message: string, code = "", retryable = true) {
    super(message);
    this.name = "PlanAgentError";
    this.code = code;
    this.retryable = retryable;
  }
}

const EVIDENCE_GROUPS = [
  {
    id: "surface",
    n: "01",
    title: "项目表层",
    description: "消费者第一眼能看到的项目轮廓",
    fields: [
      {
        key: "campaign",
        label: "项目基本信息 / 联名对象 / 上线日期",
        placeholder: "合作 IP、活动区间、覆盖城市、项目类型等",
        rows: 2,
      },
      {
        key: "landing",
        label: "主文案 / 主题 / 落地页",
        placeholder: "主标题、slogan、H5 文案、对外口径、主视觉文字",
        rows: 3,
      },
      {
        key: "timeline",
        label: "传播时间线",
        placeholder: "预热、官宣、引爆、长尾的日期与动作",
        rows: 3,
      },
    ],
  },
  {
    id: "offer",
    n: "02",
    title: "产品与体验",
    description: "卖什么、怎么卖、靠什么形成记忆",
    fields: [
      {
        key: "product",
        label: "产品 / SKU / 价格",
        placeholder: "新品、主推 SKU、定价、套餐、销量表现",
        rows: 3,
      },
      {
        key: "mechanism",
        label: "玩法 / 权益 / 购买机制",
        placeholder: "赠品、抽签、会员、兑换、限量、联名权益",
        rows: 3,
      },
      {
        key: "visual",
        label: "包装 / 视觉 / 周边",
        placeholder: "配色、角色、包材、礼盒、周边组合与成本感",
        rows: 3,
      },
      {
        key: "retail",
        label: "门店 / 快闪 / 线下活动",
        placeholder: "主题店、店装、互动、地推、展会、跨品牌场景",
        rows: 3,
      },
    ],
  },
  {
    id: "distribution",
    n: "03",
    title: "传播与分发",
    description: "谁在说、在哪里说、用什么内容说",
    fields: [
      {
        key: "channels",
        label: "渠道 / 平台 / 媒介",
        placeholder: "抖音、小红书、B站、NGA、分众、私域、门店等",
        rows: 3,
      },
      {
        key: "kol",
        label: "达人 / 内容矩阵",
        placeholder: "达人类型、量级、数量、内容题材、投放结构",
        rows: 3,
      },
      {
        key: "notes",
        label: "种草 / 视频 / 社媒文本",
        placeholder: "粘贴多条公开内容，保留标题、互动量和发布时间更有价值",
        rows: 4,
      },
    ],
  },
  {
    id: "response",
    n: "04",
    title: "人群与市场反馈",
    description: "谁被打动、市场如何回应、哪里出现矛盾",
    fields: [
      {
        key: "audience",
        label: "人群线索 / 评论画像",
        placeholder: "年龄、性别、城市、职业、兴趣、评论区共识",
        rows: 3,
      },
      {
        key: "response",
        label: "传播 / 销售 / 舆情结果",
        placeholder: "播放、搜索、互动、售罄、到店、争议与负反馈",
        rows: 3,
      },
      {
        key: "extra",
        label: "行业背景 / 竞品 / 其他证据",
        placeholder: "行业节点、竞品同期动作、历史项目、来源与未归类线索",
        rows: 3,
      },
    ],
  },
] as const;

const FIELDS = EVIDENCE_GROUPS.reduce<EvidenceField[]>(
  (all, group) => [...all, ...(group.fields as readonly EvidenceField[])],
  [],
);
const EMPTY_FORM: FormState = Object.fromEntries(
  ["brand", "project", ...FIELDS.map((field) => field.key)].map((key) => [key, ""]),
) as FormState;

const SAMPLE: FormState = {
  brand: "檬也（示例 · 虚构对手）",
  project: "秋季办公室补给计划",
  campaign: "秋季办公室补给计划；9月18日官宣，覆盖一二线写字楼门店。",
  landing:
    "主 slogan「今天也要满电下班」；主视觉把柠檬茶做成电量条，反复出现“下午三点，电量告急”。",
  timeline: "9.12 职场博主路透 → 9.18 官宣新品 → 9.20-9.30 集中探店 → 国庆前后持续办公室拼单内容。",
  product: "三款柠檬茶，定价 9-13 元；主推 9.9 元双杯拼单券；无奶茶线。",
  mechanism: "双人拼单立减；扫码入群后次日复购券；写字楼团长满 10 杯免 1 杯。",
  visual: "柠檬黄 + 银灰电量图形；杯身带今日能量刻度；周边是充电宝造型杯套。",
  retail: "写字楼下堆头、午后试饮车、快闪锤柠檬互动；店员引导企业微信群。",
  channels: "小红书做办公室场景种草；抖音做探店与剧情；视频号补量；线下写字楼地推；私域接复购。",
  kol: "2 位头部职场剧情达人；约 30 位腰部美食/职场达人；大量素人铺办公室拼单。",
  notes:
    "「下午三点的工位续命水」/「同事拼单 9.9 两杯」/「减脂期也能喝的快乐水」；大量出现加班、周会、工位。",
  audience:
    "评论区以 22-32 岁白领女性为主，但团购晒单里出现大量男性技术团队；核心城市与门店分布高度重合。",
  response:
    "主话题播放量增长快，品牌词搜索同步上升；两杯券核销量高，但单杯新品评价一般；周边被吐槽实用性低。",
  extra: "同期两个竞品都在做秋季水果茶上新，但没有集中打写字楼场景。",
};

const LEGACY_FORM_KEY = "rbb.form.v2";
const LEGACY_RESULT_KEY = "rbb.lastResult.v2";
const HISTORY_KEY = "rbb.history.v1";
const LEGACY_HISTORY_CLAIMED_KEY = "rbb.history.legacyClaimed.v1";
const LEGACY_STATE_CLAIMED_KEY = "rbb.state.legacyClaimed.v1";
const HISTORY_PAGE_SIZE = 30;

function readStored<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveStored(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* local storage can be unavailable */
  }
}

function copyRichTextFallback(richHtml: string) {
  const container = document.createElement("div");
  container.contentEditable = "true";
  container.setAttribute("aria-hidden", "true");
  container.style.position = "fixed";
  container.style.left = "-9999px";
  container.style.top = "0";
  container.style.width = "720px";
  container.style.opacity = "0";
  container.innerHTML = richHtml;
  document.body.appendChild(container);

  const range = document.createRange();
  range.selectNodeContents(container);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    selection?.removeAllRanges();
    container.remove();
  }
  return copied;
}

function uniqueHistory(entries: HistoryEntry[]) {
  return Array.from(new Map(entries.map((entry) => [entry.id, entry])).values()).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

async function requestCloudHistory(method: "GET" | "POST" | "DELETE", body?: unknown) {
  const response = await fetch("/api/history", {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = (await response.json().catch(() => ({}))) as {
    history?: HistoryEntry[];
    error?: string;
  };
  if (!response.ok) throw new Error(payload.error || "云端历史暂不可用");
  if (
    !Array.isArray(payload.history) ||
    payload.history.some((e) => !e || typeof e.id !== "string" || typeof e.createdAt !== "string")
  )
    throw Error("历史响应不完整，请重试同步");
  return uniqueHistory(payload.history);
}

function formatHistoryDate(value: string) {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function buildUserMessage(form: FormState, researchResult?: ResearchResult | null) {
  let message = `【对手品牌】${form.brand.trim()}\n【项目名称】${form.project.trim() || "未识别"}\n`;
  for (const group of EVIDENCE_GROUPS) {
    const populated = group.fields.filter((field) => form[field.key]?.trim());
    if (!populated.length) continue;
    message += `\n## ${group.title}\n`;
    for (const field of populated) message += `\n【${field.label}】\n${form[field.key].trim()}\n`;
  }
  if (researchResult) {
    const temporalContext = deriveTemporalContext(
      researchResult.sources,
      new Date(researchResult.temporalContext?.referenceDate || Date.now()),
      { brand: researchResult.brand, project: researchResult.project },
    );
    message += `\n\n${buildTemporalEvidenceBlock(temporalContext, researchResult.sources)}\n`;
  } else {
    message += `\n\n## 系统核验的事实锚点\n【当前日期】${new Date().toISOString()}\n【项目年份锚点】未锁定\n【时间纪律】没有明确来源支持时，年份必须写“未知”，不得猜测。\n`;
  }
  return message;
}

function parseModelResult(raw: string): BriefResult {
  const clean = raw
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  const parsed = JSON.parse(
    start >= 0 && end >= 0 ? clean.slice(start, end + 1) : clean,
  ) as BriefResult;
  if (!parsed || !Array.isArray(parsed.sections)) throw new Error("方案结果结构不完整，请重新生成");
  return parsed;
}

async function streamPlanAgent(
  job: PlanJob,
  userMessage: string,
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal,
) {
  const response = await fetch("/brief-reconstruction", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${job.token}`,
      "Makers-Conversation-Id": job.conversationId,
    },
    body: JSON.stringify({ jobId: job.jobId, userMessage }),
    signal,
  });
  if (!response.ok) {
    const failure = await readAgentHttpError(response);
    throw new PlanAgentError(failure.message, failure.code, failure.retryable);
  }
  if (!response.body) {
    throw new PlanAgentError("浏览器无法读取方案任务数据流");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalContent = "";
  let agentError: PlanAgentError | null = null;

  const dispatch = (part: string) => {
    let type = "";
    let dataText = "";
    for (const line of part.split("\n")) {
      if (line.startsWith("event: ")) type = line.slice(7).trim();
      if (line.startsWith("data: ")) {
        dataText += `${dataText ? "\n" : ""}${line.slice(6)}`;
      }
    }
    if (!type || !dataText) return;
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(dataText) as Record<string, unknown>;
    } catch {
      return;
    }
    onEvent({ type, data });
    if (type === "result" && typeof data.content === "string") {
      finalContent = data.content;
    }
    if (type === "error") {
      agentError = new PlanAgentError(
        typeof data.message === "string" ? data.message : "方案任务在当前阶段中断",
        typeof data.code === "string" ? data.code : "AGENT_STAGE_FAILED",
        data.retryable !== false,
      );
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) dispatch(part);
  }
  if (buffer.trim()) dispatch(buffer);
  if (agentError) throw agentError;
  if (!finalContent) {
    throw new PlanAgentError("未能收到完整的方案内容，请重试");
  }
  return finalContent;
}

const RECOVERABLE_TASK_BINDING_CODES = new Set([
  "TASK_CONVERSATION_MISMATCH",
  "TASK_INPUT_MISMATCH",
]);

function isRecoverableTaskBindingError(error: unknown) {
  return error instanceof PlanAgentError && RECOVERABLE_TASK_BINDING_CODES.has(error.code);
}

export function ReverseBriefApp({
  viewer,
  preview = false,
  caseContext,
  initialEntry,
  initialHistoryOpen = false,
}: {
  preview?: boolean;
  initialEntry?: HistoryEntry;
  initialHistoryOpen?: boolean;
  caseContext?: {
    id: string;
    title: string;
    brand: string;
    version: number;
    form: FormState;
    fingerprint: string;
    references?: import("../shared/section-references").ReferenceContext;
    confirmedCount: number;
    refresh: boolean;
    savedPlan: boolean;
    sourceChanged: boolean;
    savedFingerprint?: string;
  };
  viewer: {
    id: string;
    displayName: string;
    email: string;
    isAdmin: boolean;
    canEditArchive?: boolean;
  };
}) {
  const router = useRouter();
  const scope = initialEntry
    ? `${viewer.id}.history.${initialEntry.id}`
    : caseContext
      ? `${viewer.id}.case.${caseContext.id}`
      : viewer.id;
  const accountEntryKey = `rbb.entry.v1.${scope}`;
  const accountSourceKey = `rbb.source.v1.${scope}`;
  const [currentEntry, setCurrentEntry] = useState<HistoryEntry | null>(initialEntry || null);
  const [archiveEntry, setArchiveEntry] = useState<HistoryEntry | null>(null);
  const [archiveStatus, setArchiveStatus] = useState("");
  const [archiveLink, setArchiveLink] = useState<{ caseId: string; title: string } | null>(
    caseContext?.savedPlan ? { caseId: caseContext.id, title: caseContext.title } : null,
  );
  const [sourceFingerprint, setSourceFingerprint] = useState(caseContext?.fingerprint || "");
  const references =
    caseContext && sourceFingerprint === caseContext.fingerprint
      ? caseContext.references
      : undefined;
  const [restoredCaseDraft, setRestoredCaseDraft] = useState(false);
  const [refreshConfirm, setRefreshConfirm] = useState(false);
  const accountFormKey = `rbb.form.v3.${scope}`;
  const accountResultKey = `rbb.lastResult.v3.${scope}`;
  const accountHistoryKey = `rbb.history.v2.${viewer.id}`;
  const accountPendingKey = `rbb.history.pending.v2.${viewer.id}`;
  const [offlineEntry, setOfflineEntry] = useState<HistoryEntry | null>(null);
  const historyRequest = useRef(0);
  const queue = () => historyQueue(window.localStorage, accountPendingKey);
  function pendingHistory() {
    try {
      return queue().list();
    } catch {
      return [];
    }
  }
  function acceptHistory(cloud: HistoryEntry[], sent: HistoryEntry[], deleted?: string) {
    const received = new Set(cloud.map((e) => e.id));
    const acknowledged = new Set(sent.filter((e) => received.has(e.id)).map((e) => e.id));
    if (deleted) acknowledged.add(deleted);
    queue().acknowledge(acknowledged);
    const rest = queue().list();
    const merged = uniqueHistory([...cloud, ...rest]);
    setHistory(merged);
    saveStored(accountHistoryKey, merged);
    setHistorySync(rest.length ? "failed" : "synced");
  }
  const accountMigratedKey = `rbb.history.cloudMigrated.v2.${viewer.id}`;
  const accountResearchKey = `rbb.research.v1.${scope}`;
  const accountResearchIdentityKey = `rbb.researchIdentity.v1.${scope}`;
  const accountPlanJobKey = `rbb.planJob.v1.${scope}`;
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const formRef = useRef(form);
  formRef.current = form;
  const [result, setResult] = useState<BriefResult | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyVisible, setHistoryVisible] = useState(HISTORY_PAGE_SIZE);
  const [historySync, setHistorySync] = useState<"syncing" | "synced" | "failed">("syncing");
  const [deletingHistoryId, setDeletingHistoryId] = useState("");
  const {
    status,
    setStatus,
    generationProgress,
    setGenerationProgress,
    generationPhase,
    setGenerationPhase,
    error,
    setError,
  } = useGenerationState();
  const [copyLabel, setCopyLabel] = useState("复制到飞书");
  const [exportNotice, setExportNotice] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [preSampleForm, setPreSampleForm] = useState<FormState | null>(null);
  const [stageLabel, setStageLabel] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [pendingResumeJob, setPendingResumeJob] = useState(false);
  const planAbortRef = useRef<AbortController | null>(null);
  const researchAbortRef = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      planAbortRef.current?.abort();
      researchAbortRef.current?.abort();
      planAbortRef.current = null;
      researchAbortRef.current = null;
    },
    [],
  );
  const [showSteps, setShowSteps] = useState(false);
  const [activeGroupIndex, setActiveGroupIndex] = useState(0);
  const [workspaceMode, setWorkspaceMode] = useState<"evidence" | "brief">("evidence");
  const [researchStatus, setResearchStatus] = useState<"idle" | "loading" | "done" | "error">(
    "idle",
  );
  const [researchResult, setResearchResult] = useState<ResearchResult | null>(null);
  const [researchError, setResearchError] = useState("");
  const [preResearchForm, setPreResearchForm] = useState<FormState | null>(null);
  const [autoFilledKeys, setAutoFilledKeys] = useState<Set<string>>(new Set());
  const [autoFilledValues, setAutoFilledValues] = useState<Record<string, string>>({});
  const [researchReplacedProject, setResearchReplacedProject] = useState(false);
  const projectSwitchSnapshotRef = useRef<FormState | null>(null);
  const unboundEvidenceRef = useRef(false);

  useEffect(() => {
    if (status !== "loading") return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.max(1, Math.floor((Date.now() - started) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);
  const researchTemporalContext = useMemo(
    () =>
      researchResult
        ? deriveTemporalContext(
            researchResult.sources,
            new Date(researchResult.temporalContext?.referenceDate || Date.now()),
            { brand: researchResult.brand, project: researchResult.project },
          )
        : undefined,
    [researchResult],
  );
  const temporalSourceCount = researchTemporalContext
    ? new Set([
        ...researchTemporalContext.explicitSourceIds,
        ...researchTemporalContext.publicationSourceIds,
      ]).size
    : 0;

  useEffect(() => {
    if (!guideOpen) return;
    const closeGuideOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGuideOpen(false);
    };
    document.addEventListener("keydown", closeGuideOnEscape);
    return () => document.removeEventListener("keydown", closeGuideOnEscape);
  }, [guideOpen]);

  useEffect(() => {
    const canClaimLegacyState =
      !caseContext && !initialEntry && readStored<number>(LEGACY_STATE_CLAIMED_KEY, 0) !== 1;
    const accountForm = readStored<FormState>(accountFormKey, EMPTY_FORM);
    const accountResult = readStored<BriefResult | null>(accountResultKey, null);
    const storedResearch =
      caseContext?.refresh || initialEntry
        ? null
        : readStored<ResearchResult | null>(accountResearchKey, null);
    const storedResearchIdentity = readStored<{
      brand: string;
      project: string;
    } | null>(accountResearchIdentityKey, null);
    const storedForm = initialEntry
      ? initialEntry.form
      : caseContext
        ? (!caseContext.refresh && readStored<FormState | null>(accountFormKey, null)) ||
          caseContext.form
        : canClaimLegacyState
          ? readStored<FormState>(LEGACY_FORM_KEY, accountForm)
          : accountForm;
    const storedResult = initialEntry
      ? initialEntry.result
      : caseContext?.refresh
        ? null
        : canClaimLegacyState
          ? readStored<BriefResult | null>(LEGACY_RESULT_KEY, accountResult)
          : accountResult;
    const storedHistory = readStored<HistoryEntry[]>(accountHistoryKey, []);
    const storedPlanJob =
      initialEntry || caseContext?.refresh
        ? null
        : readStored<PendingPlanJob | null>(accountPlanJobKey, null);
    const hasStoredEvidence = FIELDS.some((field) => storedForm[field.key]?.trim());
    unboundEvidenceRef.current =
      Boolean(storedResearch) &&
      hasStoredEvidence &&
      (!storedResearchIdentity ||
        storedResearchIdentity.brand.trim() !== storedForm.brand.trim() ||
        storedResearchIdentity.project.trim() !== storedForm.project.trim());
    const legacyHistory =
      readStored<number>(LEGACY_HISTORY_CLAIMED_KEY, 0) === 1
        ? []
        : readStored<HistoryEntry[]>(HISTORY_KEY, []);
    // Hydrate the account-isolated draft after the browser storage becomes available.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm({ ...EMPTY_FORM, ...storedForm });
    const savedEntry =
      initialEntry ||
      (caseContext?.refresh ? null : readStored<HistoryEntry | null>(accountEntryKey, null));
    setCurrentEntry(savedEntry);
    if (caseContext) {
      const source = caseContext.refresh
        ? caseContext.fingerprint
        : initialEntry
          ? caseContext.savedFingerprint || ""
          : readStored<string>(accountSourceKey, caseContext.fingerprint);
      setSourceFingerprint(source);
      saveStored(accountSourceKey, source);
      setRestoredCaseDraft(
        !initialEntry &&
          !caseContext.refresh &&
          !!readStored<FormState | null>(accountFormKey, null),
      );
    }
    if (initialEntry) saveStored(accountEntryKey, initialEntry);
    if (caseContext?.refresh) {
      saveStored(accountEntryKey, null);
      saveStored(accountResearchKey, null);
      saveStored(accountResearchIdentityKey, null);
      saveStored(accountPlanJobKey, null);
      window.history.replaceState(null, "", `/c/${caseContext.id}/workbench`);
    }
    const localHistory = uniqueHistory([
      ...(Array.isArray(storedHistory) ? storedHistory : []),
      ...(Array.isArray(legacyHistory) ? legacyHistory : []),
      ...pendingHistory(),
    ]);
    setHistory(localHistory);
    if (
      storedResearch &&
      storedResearch.brand === storedForm.brand &&
      storedResearch.project === storedForm.project
    ) {
      setResearchResult(storedResearch);
      setResearchStatus("done");
    }
    if (storedPlanJob) {
      setPendingResumeJob(true);
      setStatus("error");
      setWorkspaceMode("brief");
      setError({
        message: "发现上次尚未完成的方案任务。",
        hint: "可继续恢复任务（如有检查点则从该处继续，沿用本次任务额度），或直接放弃该任务重新开始。",
      });
    } else if (storedResult) {
      setResult(storedResult);
      setStatus("done");
      setWorkspaceMode("brief");
    }
    saveStored(accountFormKey, storedForm);
    saveStored(accountResultKey, storedResult);
    if (!caseContext && !initialEntry) saveStored(LEGACY_STATE_CLAIMED_KEY, 1);
    void syncHistory(localHistory);
    // Loading stored state once after hydration is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!researchTemporalContext?.primaryYear || researchTemporalContext.confidence === "low") {
      return;
    }
    // Upgrade a legacy month/day-only draft as soon as verified evidence locks
    // the project year. Explicit years are preserved for human review.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setForm((current) => {
      const normalizedTimeline = normalizeTimelineYear(
        current.timeline || "",
        researchTemporalContext,
      );
      if (normalizedTimeline === current.timeline) return current;
      const next = { ...current, timeline: normalizedTimeline };
      saveStored(accountFormKey, next);
      return next;
    });
  }, [accountFormKey, researchTemporalContext]);

  const filled = useMemo(() => FIELDS.filter((field) => form[field.key]?.trim()).length, [form]);
  const canRun = !preview && Boolean(form.brand.trim()) && filled > 0 && status !== "loading";
  const canResearch =
    !preview && Boolean(form.brand.trim() && form.project.trim()) && researchStatus !== "loading";
  const activeGroup = EVIDENCE_GROUPS[activeGroupIndex];
  const activeGroupFilled = activeGroup.fields.filter((field) => form[field.key]?.trim()).length;
  const evidenceProgress = Math.round((filled / FIELDS.length) * 100);
  const readinessLabel = !form.brand.trim()
    ? "先确定分析对象"
    : !form.project.trim()
      ? "补上项目名，可先做公开研究"
      : filled === 0
        ? "至少加入一条公开证据"
        : filled < 4
          ? "可以生成，但证据仍偏少"
          : filled < 8
            ? "证据结构已经成形"
            : "证据覆盖充分";

  function updateForm(key: string, value: string) {
    setPreSampleForm(null);
    const changesIdentity =
      (key === "brand" || key === "project") && value.trim() !== form[key].trim();
    if (
      changesIdentity &&
      !projectSwitchSnapshotRef.current &&
      FIELDS.some((field) => form[field.key]?.trim())
    ) {
      projectSwitchSnapshotRef.current = { ...form };
      saveStored(accountFormKey + ".previousIdentity", {
        brand: form.brand,
        project: form.project,
      });
    }
    const next = { ...form, [key]: value };
    setForm(next);
    saveStored(accountFormKey, next);
    if (autoFilledKeys.has(key)) {
      setAutoFilledKeys((current) => {
        const updated = new Set(current);
        updated.delete(key);
        return updated;
      });
    }
    if (
      researchResult &&
      ((key === "brand" && value.trim() !== researchResult.brand) ||
        (key === "project" && value.trim() !== researchResult.project))
    ) {
      setResearchResult(null);
      setResearchStatus("idle");
      setResearchError("");
      setPreResearchForm(null);
      setAutoFilledKeys(new Set());
      setResearchReplacedProject(false);
      saveStored(accountResearchKey, null);
    }
  }

  function cancelResearch() {
    researchAbortRef.current?.abort();
    researchAbortRef.current = null;
    setResearchStatus("idle");
    setResearchError("");
  }

  async function researchPublicInfo() {
    if (!canResearch) return;
    researchAbortRef.current?.abort();
    const controller = new AbortController();
    researchAbortRef.current = controller;
    setResearchStatus("loading");
    setResearchError("");
    const projectSwitchSnapshot = projectSwitchSnapshotRef.current;
    const resetsUnboundEvidence = unboundEvidenceRef.current;
    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand: form.brand.trim(),
          project: form.project.trim(),
        }),
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => ({}))) as
        | ResearchResult
        | { error?: string };
      if (!response.ok || !("fields" in payload)) {
        throw new Error(
          "error" in payload && payload.error ? payload.error : "公开信息整理没有完成",
        );
      }

      if (controller.signal.aborted) return;
      const currentForm = formRef.current;
      if (
        currentForm.brand.trim() !== payload.brand ||
        currentForm.project.trim() !== payload.project
      ) {
        setResearchStatus("idle");
        return;
      }
      const { next, replacedProject } = prepareResearchMerge(
        currentForm,
        projectSwitchSnapshot || (resetsUnboundEvidence ? { ...currentForm } : null),
        FIELDS.map((field) => field.key),
        resetsUnboundEvidence,
      );
      setPreResearchForm(
        replacedProject ? projectSwitchSnapshot || { ...currentForm } : { ...currentForm },
      );
      const applied = new Set<string>();
      const appliedMap: Record<string, string> = {};
      for (const field of FIELDS) {
        const suggestion = payload.fields[field.key];
        const suggestionValue =
          suggestion?.value.trim() && field.key === "timeline" && payload.temporalContext
            ? normalizeTimelineYear(suggestion.value.trim(), payload.temporalContext)
            : suggestion?.value.trim() || "";
        const previousSuggestion = researchResult?.fields[field.key]?.value.trim() || "";
        const currentValue = next[field.key]?.trim() || "";
        const isPreviousAutoFill =
          Boolean(previousSuggestion) && currentValue === previousSuggestion;
        const isMissingOnlyVerifiedYear =
          field.key === "timeline" &&
          Boolean(currentValue) &&
          Boolean(payload.temporalContext) &&
          normalizeTimelineYear(currentValue, payload.temporalContext!) === suggestionValue;
        if (
          (!currentValue || isPreviousAutoFill || isMissingOnlyVerifiedYear) &&
          suggestion &&
          suggestion.status !== "missing" &&
          suggestionValue
        ) {
          next[field.key] = suggestionValue;
          applied.add(field.key);
          appliedMap[field.key] = suggestionValue;
        }
      }
      setForm(next);
      setAutoFilledKeys(applied);
      setAutoFilledValues(appliedMap);
      setResearchReplacedProject(replacedProject);
      setResearchResult(payload);
      setResearchStatus("done");
      projectSwitchSnapshotRef.current = null;
      unboundEvidenceRef.current = false;
      saveStored(accountFormKey, next);
      saveStored(accountResearchKey, payload);
      saveStored(accountResearchIdentityKey, {
        brand: payload.brand,
        project: payload.project,
      });
    } catch (caught) {
      if (controller.signal.aborted || researchAbortRef.current !== controller) return;
      if (caught instanceof DOMException && caught.name === "AbortError") {
        setResearchStatus("idle");
        return;
      }
      setResearchError(caught instanceof Error ? caught.message : "公开信息整理没有完成");
      setResearchStatus("error");
    } finally {
      if (researchAbortRef.current === controller) researchAbortRef.current = null;
    }
  }

  function undoResearchFill() {
    if (!researchResult || !preResearchForm) return;
    if (researchReplacedProject) {
      const restored = { ...EMPTY_FORM, ...preResearchForm };
      setForm(restored);
      setResearchResult(null);
      setResearchStatus("idle");
      setResearchError("");
      setAutoFilledKeys(new Set());
      setAutoFilledValues({});
      setResearchReplacedProject(false);
      setPreResearchForm(null);
      projectSwitchSnapshotRef.current = null;
      unboundEvidenceRef.current = false;
      saveStored(accountFormKey, restored);
      saveStored(accountResearchKey, null);
      saveStored(accountResearchIdentityKey, {
        brand: restored.brand,
        project: restored.project,
      });
      return;
    }
    const next = { ...form };
    for (const key of autoFilledKeys) {
      const appliedValue = autoFilledValues[key] ?? researchResult.fields[key]?.value;
      if (next[key] === appliedValue) {
        next[key] = preResearchForm[key] || "";
      }
    }
    setForm(next);
    setAutoFilledKeys(new Set());
    setAutoFilledValues({});
    setResearchReplacedProject(false);
    saveStored(accountFormKey, next);
  }

  async function syncHistory(localHistory = history) {
    setHistorySync("syncing");
    const request = ++historyRequest.current;
    try {
      const pending = queue().list();
      const hasMigrated = window.localStorage.getItem(accountMigratedKey) === "1";
      const toUpload = uniqueHistory(hasMigrated ? pending : [...localHistory, ...pending]);

      const cloudHistory = toUpload.length
        ? await requestCloudHistory("POST", { entries: toUpload })
        : await requestCloudHistory("GET");
      if (request !== historyRequest.current) return;
      acceptHistory(cloudHistory, toUpload);
      window.localStorage.setItem(accountMigratedKey, "1");
      window.localStorage.setItem(LEGACY_HISTORY_CLAIMED_KEY, "1");
    } catch {
      if (request === historyRequest.current) setHistorySync("failed");
    }
  }

  async function archiveResult(nextResult: BriefResult, submittedForm: FormState = form) {
    const entry: HistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      brand: nextResult.brand || submittedForm.brand || "未命名品牌",
      campaignName:
        nextResult.campaign_name ||
        submittedForm.project ||
        nextResult.brand ||
        submittedForm.brand ||
        "未命名方案",
      overallConfidence: nextResult.overall_confidence || "medium",
      form: { ...submittedForm },
      result: nextResult,
    };
    setCurrentEntry(entry);
    saveStored(accountEntryKey, entry);
    setArchiveLink(null);
    const optimistic = uniqueHistory([entry, ...history]);
    const pending = uniqueHistory([entry, ...pendingHistory()]);
    const request = ++historyRequest.current;
    setHistory(optimistic);
    setHistorySync("syncing");
    saveStored(accountHistoryKey, optimistic);
    try {
      queue().put(entry);
    } catch {
      setArchiveStatus("本机待传存储不可用，请在离开前导出方案。");
    }

    try {
      const cloudHistory = await requestCloudHistory("POST", { entries: pending });
      if (request === historyRequest.current) acceptHistory(cloudHistory, pending);
      if (!cloudHistory.some((e) => e.id === entry.id)) throw Error("HISTORY_NOT_ACKNOWLEDGED");
      if (caseContext && viewer.canEditArchive) await attachCurrentPlan(entry, true);
    } catch {
      setHistorySync("failed");
      if (caseContext)
        setArchiveStatus(
          viewer.canEditArchive
            ? "方案已保留在本机，尚未归入案卷。请重试保存。"
            : "方案已保留在本机，云端历史同步失败，请重试保存。",
        );
    }
  }

  async function attachCurrentPlan(entry: HistoryEntry, uploaded = false) {
    if (!caseContext || !viewer.canEditArchive) return;
    setArchiveStatus("正在保存到案卷…");
    try {
      if (!uploaded) await requestCloudHistory("POST", { entries: [entry] });
      const linked = await savePlanToCase(entry.id, caseContext.id, sourceFingerprint);
      setArchiveLink(linked);
      setArchiveStatus("方案已保存到本案卷，原证据与输入快照一并保留。");
    } catch (e) {
      setArchiveStatus(
        `方案归档未完成：${e instanceof Error ? e.message : "请重试"}。本机结果仍保留。`,
      );
    }
  }
  async function prepareArchive(entry: HistoryEntry) {
    if (!viewer.canEditArchive) return;
    try {
      await requestCloudHistory("POST", { entries: [entry] });
      setArchiveEntry(entry);
    } catch {
      setArchiveStatus("历史尚未同步，暂时无法归档；本机方案已保留，请稍后重试。");
    }
  }

  function openHistoryEntry(entry: HistoryEntry) {
    if (historySync === "failed" || pendingHistory().some((e) => e.id === entry.id)) {
      setOfflineEntry(entry);
      return;
    }
    router.push(`/workbench?entry=${encodeURIComponent(entry.id)}`);
  }

  async function deleteHistoryEntry(entry: HistoryEntry) {
    const request = ++historyRequest.current;
    setConfirmDeleteId("");
    const previous = history;
    const optimistic = previous.filter((item) => item.id !== entry.id);
    setDeletingHistoryId(entry.id);
    setHistory(optimistic);
    setHistorySync("syncing");
    saveStored(accountHistoryKey, optimistic);

    try {
      const cloudHistory = await requestCloudHistory("DELETE", { id: entry.id });
      if (request === historyRequest.current) acceptHistory(cloudHistory, [], entry.id);
    } catch {
      if (request !== historyRequest.current) return;
      setHistory(previous);
      saveStored(accountHistoryKey, previous);
      setHistorySync("failed");
    } finally {
      setDeletingHistoryId("");
    }
  }

  async function requestPlanJob(userMessage: string, evidenceHash: string, signal: AbortSignal) {
    const intentKey = accountPlanJobKey + ".create";
    const pending = readStored<PendingPlanJob | null>(accountPlanJobKey, null);
    const resumeJobId = pending?.userMessage === userMessage ? pending.jobId : undefined;
    if (pending && !resumeJobId)
      throw Error("原任务证据与当前输入不同。请先核对或明确放弃原任务。");
    const old = readStored<{ jobId: string; userMessage: string } | null>(intentKey, null);
    const createJobId =
      old?.userMessage === userMessage ? old.jobId : "job_" + crypto.randomUUID().replace(/-/g, "");
    if (!resumeJobId)
      window.localStorage.setItem(
        intentKey,
        JSON.stringify({ jobId: createJobId, userMessage, evidenceHash }),
      );
    const makeRequest = (jobId?: string) =>
      fetch("/api/plan-jobs", {
        signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userMessage,
          ...(jobId ? { resumeJobId: jobId } : { createJobId }),
        }),
      });

    const response = await makeRequest(resumeJobId);
    if (response.status === 404 && resumeJobId) {
      throw new PlanAgentError(
        "未找到原任务。请核对历史，放弃后再手动新建，新任务将占用额度。",
        "JOB_NOT_FOUND",
        false,
      );
    }
    const payload = (await response.json().catch(() => ({}))) as PlanJob | { error?: string };
    if (!response.ok || !("jobId" in payload)) {
      throw new PlanAgentError(
        "error" in payload && payload.error ? payload.error : "暂时无法创建方案任务",
        `JOB_HTTP_${response.status}`,
        response.status >= 500,
      );
    }
    return payload;
  }

  async function restartPlanJob(jobId: string, userMessage: string, signal: AbortSignal) {
    const response = await fetch("/api/plan-jobs", {
      signal,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userMessage, restartJobId: jobId }),
    });
    const payload = (await response.json().catch(() => ({}))) as PlanJob | { error?: string };
    if (!response.ok || !("jobId" in payload)) {
      throw new PlanAgentError(
        "error" in payload && payload.error ? payload.error : "暂时无法重新初始化方案任务",
        `JOB_RESTART_HTTP_${response.status}`,
        response.status >= 500,
      );
    }
    return payload;
  }

  function handleAgentEvent(event: AgentEvent) {
    if (event.type === "phase") {
      const phase = event.data.id;
      if (
        phase === "preparing" ||
        phase === "foundation" ||
        phase === "strategy" ||
        phase === "activation" ||
        phase === "validating"
      ) {
        setGenerationPhase(phase);
      }
      if (typeof event.data.label === "string" && event.data.label.trim()) {
        setStageLabel(event.data.label.trim());
      }
    }
    if (event.type === "checkpoint" && event.data.restored === true) {
      setStageLabel("已恢复上次保存的阶段结果，继续后续推演…");
    }
    if (event.type === "heartbeat") {
      setStageLabel((current) => current || "正在深度推演中，阶段进度会自动保存…");
    }
    if (
      (event.type === "phase" || event.type === "checkpoint" || event.type === "result") &&
      typeof event.data.progress === "number"
    ) {
      setGenerationProgress((current) =>
        Math.max(current, Math.min(99, event.data.progress as number)),
      );
    }
  }

  function cancelAnalysis() {
    setPendingResumeJob(Boolean(readStored<PendingPlanJob | null>(accountPlanJobKey, null)));
    planAbortRef.current?.abort();
    planAbortRef.current = null;
    setStatus("idle");
    setStageLabel("");
    setWorkspaceMode("evidence");
  }

  function discardPendingJob() {
    saveStored(accountPlanJobKey, null);
    saveStored(accountPlanJobKey + ".create", null);
    setPendingResumeJob(false);
    setError({ message: "", hint: "" });
    setStatus("idle");
    setWorkspaceMode("evidence");
  }

  async function analyze() {
    if (!canRun) return;
    const previous =
      projectSwitchSnapshotRef.current ||
      readStored<FormState | null>(accountFormKey + ".previousIdentity", null);
    if (
      (unboundEvidenceRef.current ||
        (previous &&
          (previous.brand.trim() !== form.brand.trim() ||
            previous.project.trim() !== form.project.trim()))) &&
      FIELDS.some((f) => form[f.key]?.trim())
    ) {
      if (
        !window.confirm(
          "品牌或项目已变更，表单可能仍有上一项目的证据。已逐条核对并确认用于当前项目？",
        )
      )
        return;
      projectSwitchSnapshotRef.current = null;
      unboundEvidenceRef.current = false;
      saveStored(accountFormKey + ".previousIdentity", null);
    }
    planAbortRef.current?.abort();
    const controller = new AbortController();
    planAbortRef.current = controller;
    const submittedForm = { ...form };
    setPendingResumeJob(false);
    setStageLabel("");
    setElapsedSeconds(0);
    setWorkspaceMode("brief");
    setGenerationPhase("preparing");
    setGenerationProgress(4);
    setStatus("loading");
    setResult(null);
    setError({ message: "", hint: "" });
    let activeJob: PlanJob | null = null;
    try {
      const evidenceHash = await hashPlanInput(
        JSON.stringify({ form: submittedForm, researchResult }),
      );
      const pending = readStored<PendingPlanJob | null>(accountPlanJobKey, null);
      const intent = readStored<{ evidenceHash: string; userMessage: string } | null>(
        accountPlanJobKey + ".create",
        null,
      );
      const saved = pending ?? intent;
      const userMessage =
        saved?.evidenceHash === evidenceHash && saved.userMessage
          ? saved.userMessage
          : buildUserMessage(submittedForm, researchResult);
      activeJob = await requestPlanJob(userMessage, evidenceHash, controller.signal);
      const saveActiveJob = (job: PlanJob) =>
        saveStored(accountPlanJobKey, {
          jobId: job.jobId,
          conversationId: job.conversationId,
          inputHash: job.inputHash,
          evidenceHash,
          userMessage,
          createdAt: new Date().toISOString(),
        } satisfies PendingPlanJob);
      controller.signal.throwIfAborted();
      saveActiveJob(activeJob);
      if (readStored<PendingPlanJob | null>(accountPlanJobKey, null)?.jobId === activeJob.jobId)
        saveStored(accountPlanJobKey + ".create", null);
      let raw: string;
      try {
        raw = await streamPlanAgent(activeJob, userMessage, handleAgentEvent, controller.signal);
      } catch (firstAttemptError) {
        if (firstAttemptError instanceof DOMException && firstAttemptError.name === "AbortError") {
          throw firstAttemptError;
        }
        if (!isRecoverableTaskBindingError(firstAttemptError)) {
          throw firstAttemptError;
        }
        if (!window.confirm("原任务无法绑定，重新开始将再次占用一次额度。确认重启？"))
          throw firstAttemptError;
        activeJob = await restartPlanJob(activeJob.jobId, userMessage, controller.signal);
        controller.signal.throwIfAborted();
        saveActiveJob(activeJob);
        setGenerationPhase("preparing");
        setGenerationProgress(4);
        try {
          raw = await streamPlanAgent(activeJob, userMessage, handleAgentEvent, controller.signal);
        } catch (secondAttemptError) {
          if (
            secondAttemptError instanceof DOMException &&
            secondAttemptError.name === "AbortError"
          ) {
            throw secondAttemptError;
          }
          if (isRecoverableTaskBindingError(secondAttemptError)) {
            saveStored(accountPlanJobKey, null);
            throw new PlanAgentError(
              "当前证据未能与后台任务正确绑定，请返回证据页后重新生成",
              "TASK_BINDING_RECOVERY_FAILED",
              false,
            );
          }
          throw secondAttemptError;
        }
      }
      controller.signal.throwIfAborted();
      setGenerationPhase("validating");
      setGenerationProgress((current) => Math.max(current, 94));
      const parsed = parseModelResult(raw);
      const temporalCheck = validateTemporalResult(parsed, researchTemporalContext);
      if (!temporalCheck.valid) {
        throw new Error(`TEMPORAL_CONFLICT:${temporalCheck.message}`);
      }
      setGenerationProgress(100);
      setResult(parsed);
      setStatus("done");
      saveStored(accountResultKey, parsed);
      saveStored(accountPlanJobKey, null);
      void archiveResult(parsed, submittedForm);
    } catch (caught) {
      if (planAbortRef.current !== controller) return;
      if (
        controller.signal.aborted ||
        (caught instanceof DOMException && caught.name === "AbortError")
      ) {
        setPendingResumeJob(Boolean(readStored<PendingPlanJob | null>(accountPlanJobKey, null)));
        setStatus("idle");
        setStageLabel("");
        setWorkspaceMode("evidence");
        return;
      }
      const detail = caught instanceof Error ? caught.message : "未知错误";
      const terminalValidationFailure =
        detail.startsWith("TEMPORAL_CONFLICT:") || detail.includes("结构不完整");
      if (terminalValidationFailure) {
        saveStored(accountPlanJobKey, null);
      }
      setPendingResumeJob(Boolean(readStored<PendingPlanJob | null>(accountPlanJobKey, null)));
      setError({
        message: detail.startsWith("TEMPORAL_CONFLICT:")
          ? "方案被时间事实校验拦截。"
          : caught instanceof PlanAgentError
            ? caught.retryable
              ? "方案任务已暂停。"
              : "方案任务需要重新创建。"
            : "这次方案重建没有完成。",
        hint: detail.startsWith("TEMPORAL_CONFLICT:")
          ? `${detail.slice("TEMPORAL_CONFLICT:".length)} 系统没有保存这份结果，请重新生成。`
          : detail.includes("结构不完整")
            ? `${detail}。这份最终结果没有写入历史；重新生成会创建新的任务。`
            : caught instanceof PlanAgentError && caught.retryable
              ? `${detail}。证据与已完成阶段均已保留；重试时会从上次阶段续跑，沿用本次任务额度。`
              : detail,
      });
      setStatus("error");
    } finally {
      if (planAbortRef.current === controller) planAbortRef.current = null;
    }
  }

  function resetAnalysis() {
    if (initialEntry && !caseContext) {
      router.push("/workbench");
      return;
    }
    planAbortRef.current?.abort();
    planAbortRef.current = null;
    window.history.replaceState(
      null,
      "",
      caseContext ? `/c/${caseContext.id}/workbench` : "/workbench",
    );
    setCurrentEntry(null);
    saveStored(accountEntryKey, null);
    saveStored(accountPlanJobKey, null);
    setPendingResumeJob(false);
    setArchiveLink(null);
    setArchiveStatus("");
    setExportNotice("");
    setResult(null);
    setStatus("idle");
    setWorkspaceMode("evidence");
    saveStored(accountResultKey, null);
  }

  async function copyResult() {
    if (!result) return;
    const markdown = buildBriefMarkdown(result, { fallbackBrand: form.brand, references });
    const richHtml = markdownToRichHtml(markdown);
    let copied = false;
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([richHtml], {
              type: "text/html;charset=utf-8",
            }),
            "text/plain": new Blob([markdown], {
              type: "text/plain;charset=utf-8",
            }),
          }),
        ]);
        copied = true;
      } else {
        await navigator.clipboard.writeText(markdown);
        copied = true;
      }
    } catch {
      copied = copyRichTextFallback(richHtml);
    }
    if (copied) {
      setCopyLabel("已复制，去飞书粘贴");
    } else {
      setCopyLabel("复制失败，请重试");
    }
    window.setTimeout(() => setCopyLabel("复制到飞书"), 1800);
  }

  function exportMarkdown() {
    if (!result) return;
    const markdown = buildBriefMarkdown(result, { fallbackBrand: form.brand, references });
    const blob = new Blob([markdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${sanitizeDocumentFilename(briefDocumentTitle(result, form.brand))}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function exportPdf() {
    if (!result) return;
    setExportNotice("");
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setExportNotice("浏览器拦截了打印窗口，请允许本站弹窗后重试，或先导出 Markdown。");
      return;
    }
    printWindow.opener = null;
    printWindow.document.open();
    printWindow.document.write(
      buildPrintableDocument(result, { fallbackBrand: form.brand, references }),
    );
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => printWindow.print(), 250);
  }

  return (
    <div className="integrated-site">
      <SiteHeader viewer={viewer} preview={preview} />
      <main className="app-shell integrated-workbench">
        {!initialHistoryOpen && (
          <section className="analysis-toolbar" aria-label="分析工具">
            <nav className="workspace-switch" aria-label="工作区">
              <button
                type="button"
                className={workspaceMode === "evidence" ? "active" : ""}
                onClick={() => setWorkspaceMode("evidence")}
              >
                证据
              </button>
              {(status !== "idle" || Boolean(result)) && (
                <button
                  type="button"
                  className={workspaceMode === "brief" ? "active" : ""}
                  onClick={() => setWorkspaceMode("brief")}
                >
                  {status === "loading" ? "方案（生成中…）" : "方案"}
                </button>
              )}
            </nav>
            <div className="top-actions">
              <button
                type="button"
                className="icon-btn guide-trigger"
                onClick={() => {
                  setGuideOpen((current) => !current);
                }}
                aria-expanded={guideOpen}
                aria-controls="usage-guide"
              >
                <span className="guide-label-full">使用说明</span>
                <span className="guide-label-short">说明</span>
              </button>
            </div>
          </section>
        )}

        {!initialHistoryOpen && (
          <section className="workbench-context" aria-label="案卷与分析">
            <div>
              <Link href={caseContext ? `/c/${caseContext.id}` : "/"}>
                {caseContext ? "← 返回案卷" : "← 档案柜"}
              </Link>
              <strong>
                {caseContext ? `${caseContext.brand} / ${caseContext.title}` : "分析方案"}
              </strong>
              <p>
                {caseContext?.savedPlan
                  ? "当前显示归档时的方案与原输入。需要使用最新案卷依据时，请重新带入事实。"
                  : caseContext
                    ? `已带入 ${caseContext.confirmedCount} 条已确认事实及来源。${restoredCaseDraft ? "正在续写本案卷的本机草稿。" : "补充证据后，生成的方案保存到你自己的历史，其他账号不可见。"}`
                    : "从证据开始分析，方案与历史仅当前账号可见。"}
              </p>
              {(caseContext?.sourceChanged ||
                (caseContext &&
                  !!sourceFingerprint &&
                  sourceFingerprint !== caseContext.fingerprint)) && (
                <p className="archive-warning">
                  案卷依据已有更新。当前输入／方案保留原快照，重新分析前请核对最新事实。
                </p>
              )}
              {archiveStatus && <p role="status">{archiveStatus}</p>}
            </div>
            <div className="workbench-context-actions">
              {caseContext && (
                <Link className="icon-btn" href={`/c/${caseContext.id}/research`}>
                  研究材料
                </Link>
              )}
              {caseContext &&
                (refreshConfirm ? (
                  <div role="alert">
                    <p>将替换本案卷的本机草稿，已归档方案保留。</p>
                    <a href={`/c/${caseContext.id}/workbench?refresh=${caseContext.version}`}>
                      确认重新带入
                    </a>
                    <button type="button" onClick={() => setRefreshConfirm(false)}>
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setRefreshConfirm(true)}
                  >
                    重新带入事实
                  </button>
                ))}
              {viewer.canEditArchive && currentEntry && !archiveLink && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() =>
                    caseContext
                      ? void attachCurrentPlan(currentEntry)
                      : void prepareArchive(currentEntry)
                  }
                >
                  {caseContext ? "保存方案到案卷" : "归入案卷"}
                </button>
              )}
              {archiveLink && (
                <Link className="btn-primary" href={`/c/${archiveLink.caseId}`}>
                  查看已归档案卷 →
                </Link>
              )}
            </div>
          </section>
        )}
        {initialHistoryOpen && archiveStatus && (
          <p className="history-archive-status" role="status">
            {archiveStatus}
            {archiveLink && <Link href={"/c/" + archiveLink.caseId}> 查看案卷 →</Link>}
          </p>
        )}
        {viewer.canEditArchive && archiveEntry && (
          <PlanArchiveDialog
            entry={archiveEntry}
            onClose={() => setArchiveEntry(null)}
            onSaved={(value) => {
              setArchiveEntry(null);
              setArchiveLink(value);
              setArchiveStatus(`已归入「${value.title}」，原历史仍保留。`);
            }}
          />
        )}

        {guideOpen && (
          <button
            type="button"
            className="settings-backdrop"
            aria-label="关闭使用说明"
            onClick={() => {
              setGuideOpen(false);
            }}
          />
        )}

        <aside
          id="usage-guide"
          className={`usage-guide ${guideOpen ? "open" : ""}`}
          aria-hidden={!guideOpen}
          aria-labelledby="usage-guide-title"
          role="dialog"
          aria-modal="true"
        >
          <header className="usage-guide-header">
            <div>
              <p className="eyebrow">使用说明</p>
              <h2 id="usage-guide-title">五步完成一次营销反推</h2>
              <p>先收集可核验事实，再让系统重建背后的决策逻辑。</p>
            </div>
            <button type="button" onClick={() => setGuideOpen(false)} aria-label="关闭使用说明">
              关闭
            </button>
          </header>

          <ol className="usage-steps">
            <li>
              <span>01</span>
              <div>
                <h3>确定分析对象</h3>
                <p>填写品牌和具体项目名。项目名越准确，公开检索越不容易混入其他活动。</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>检索公开信息</h3>
                <p>点击“检索并补全”，系统会整理网页、微信公众号和小红书中的公开线索。</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>复核并补齐证据</h3>
                <p>
                  按四类共十三项检查自动结果。优先补日期、数量、原话和来源链接；不确定的内容可以留空。
                </p>
              </div>
            </li>
            <li>
              <span>04</span>
              <div>
                <h3>生成反推方案</h3>
                <p>
                  证据不必全部填满。点击“用当前证据生成方案”，系统会分阶段重建策略、执行和风险判断。
                </p>
              </div>
            </li>
            <li>
              <span>05</span>
              <div>
                <h3>复核、保存与导出</h3>
                <p>
                  重点检查置信度、矛盾点和未知项。方案会同步到历史，也可复制到飞书或导出
                  PDF、Markdown。
                </p>
              </div>
            </li>
          </ol>

          <section className="usage-principles" aria-labelledby="usage-principles-title">
            <div>
              <p className="eyebrow">分析纪律</p>
              <h3 id="usage-principles-title">三条使用原则</h3>
            </div>
            <div className="usage-principle-grid">
              <article>
                <b>证据先于结论</b>
                <span>真实链接、日期和原话，比完整但模糊的概括更有价值。</span>
              </article>
              <article>
                <b>留空胜于猜测</b>
                <span>查不到就留给人工补齐，不要把模型推断当成公开事实。</span>
              </article>
              <article>
                <b>反推不是复述</b>
                <span>关注动作背后的目标、取舍、矛盾和多个可能解释。</span>
              </article>
            </div>
          </section>

          <footer className="usage-guide-actions">
            <button
              type="button"
              className="usage-primary"
              onClick={() => {
                setGuideOpen(false);
                setWorkspaceMode("evidence");
                setActiveGroupIndex(0);
              }}
            >
              开始填写证据
            </button>
            <button
              type="button"
              onClick={() => {
                setGuideOpen(false);
                router.push("/plans");
                void syncHistory();
              }}
            >
              查看历史方案
            </button>
          </footer>
          <div
            className="model-status provider-attribution"
            style={{ marginTop: 12, justifyContent: "flex-start" }}
            aria-label="Powered by DeepSeek"
          >
            <span className="provider-mark" aria-hidden="true">
              <Image src="/brand/deepseek-mark.svg" alt="" width={19} height={16} />
            </span>
            <span className="provider-copy">
              <small>智能推导支持</small>
              <strong>DeepSeek</strong>
            </span>
          </div>
        </aside>

        {initialHistoryOpen && (
          <section className="plan-history-page" aria-label="方案历史">
            <header className="history-header">
              <div>
                <p className="eyebrow">方案档案</p>
                <h1>方案历史</h1>
                <p className="history-description">回看每一次推演，方案仅你自己可见。</p>
              </div>
              <Link className="primary-btn" href="/workbench">
                进入分析 →
              </Link>
            </header>
            <div className="history-meta">
              <span className={`history-sync ${historySync}`}>
                {historySync === "syncing"
                  ? "正在与账号同步…"
                  : historySync === "synced"
                    ? "已与登录账号同步"
                    : "同步暂不可用 · 已保留本机副本"}
              </span>
              <b>{history.length} 份 · 不自动删除旧记录</b>
              <button
                type="button"
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([JSON.stringify(history, null, 2)], { type: "application/json" }),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "AUSPEX-方案历史.json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                导出全部历史
              </button>
              <span>账号保存上限5MB；超限会提示，原记录保留。</span>
            </div>
            {offlineEntry && (
              <article className="history-item">
                <button onClick={() => setOfflineEntry(null)}>关闭本机副本</button>
                <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {buildBriefMarkdown(offlineEntry.result, {
                    fallbackBrand: offlineEntry.brand,
                    generatedAt: new Date(offlineEntry.createdAt),
                  })}
                </pre>
              </article>
            )}
            <div className="history-list">
              {history.length === 0 && (
                <div className="history-empty">
                  <span>{historySync === "syncing" ? "··" : "00"}</span>
                  <h3>
                    {historySync === "failed"
                      ? "暂时无法读取云端记录"
                      : historySync === "syncing"
                        ? "正在读取云端记录"
                        : "还没有历史记录"}
                  </h3>
                  {historySync === "failed" && (
                    <button onClick={() => void syncHistory()}>重试同步</button>
                  )}
                  <p>
                    {historySync === "syncing"
                      ? "登录账号下的方案会出现在这里。"
                      : "完成一次方案重建后，会自动同步到登录账号。"}
                  </p>
                </div>
              )}
              {history.slice(0, historyVisible).map((entry, index) => (
                <article className="history-item" key={entry.id}>
                  <div className="history-item-top">
                    <span>{String(history.length - index).padStart(2, "0")}</span>
                    <time dateTime={entry.createdAt}>{formatHistoryDate(entry.createdAt)}</time>
                    <b className={`history-confidence ${entry.overallConfidence}`}>
                      {CONFIDENCE_LABEL[entry.overallConfidence]}
                    </b>
                  </div>
                  <h3>{entry.campaignName}</h3>
                  <p>{entry.brand}</p>
                  <div className="history-actions">
                    <button type="button" onClick={() => openHistoryEntry(entry)}>
                      打开方案
                    </button>
                    {viewer.canEditArchive && (
                      <button type="button" onClick={() => void prepareArchive(entry)}>
                        归入案卷
                      </button>
                    )}
                    {confirmDeleteId === entry.id ? (
                      <>
                        <button
                          type="button"
                          className="danger"
                          disabled={deletingHistoryId === entry.id}
                          onClick={() => void deleteHistoryEntry(entry)}
                        >
                          {deletingHistoryId === entry.id ? "删除中…" : "确认删除"}
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId("")}>
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="danger"
                        disabled={deletingHistoryId === entry.id}
                        onClick={() => setConfirmDeleteId(entry.id)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {historyVisible < history.length && (
              <div style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setHistoryVisible((n) => n + HISTORY_PAGE_SIZE)}
                >
                  再显示 30 条（还有 {history.length - historyVisible} 条）
                </button>
              </div>
            )}
          </section>
        )}

        {!initialHistoryOpen &&
          (workspaceMode === "evidence" ? (
            <div className="evidence-studio">
              <aside className="flow-rail">
                <div className="flow-intro">
                  <p className="eyebrow">分析方案</p>
                  <h1>从证据开始</h1>
                  <p>收集公开动作，重建背后的决策逻辑。</p>
                </div>

                <button
                  type="button"
                  className="step-summary"
                  aria-expanded={showSteps}
                  aria-controls="group-list"
                  onClick={() => setShowSteps(!showSteps)}
                >
                  <span>
                    第 {activeGroupIndex + 1} / {EVIDENCE_GROUPS.length} 步　{activeGroup.title}
                  </span>
                  <span>{showSteps ? "收起 ↑" : "切换步骤 ↓"}</span>
                </button>
                <nav
                  id="group-list"
                  data-open={showSteps}
                  className="evidence-stepper"
                  aria-label="证据类别"
                >
                  {EVIDENCE_GROUPS.map((group, index) => {
                    const groupFilled = group.fields.filter((field) =>
                      form[field.key]?.trim(),
                    ).length;
                    return (
                      <button
                        type="button"
                        key={group.id}
                        className={index === activeGroupIndex ? "active" : ""}
                        onClick={() => {
                          setActiveGroupIndex(index);
                          setShowSteps(false);
                        }}
                        aria-current={index === activeGroupIndex ? "step" : undefined}
                      >
                        <span>{group.n}</span>
                        <span className="step-copy">
                          <b>{group.title}</b>
                          <small>{group.description}</small>
                        </span>
                        <i>
                          {groupFilled}/{group.fields.length}
                        </i>
                      </button>
                    );
                  })}
                </nav>

                <div
                  className="rail-progress"
                  aria-label={`已填写 ${filled} 类证据，共 ${FIELDS.length} 类`}
                >
                  <div>
                    <span>填写进度</span>
                    <b>{evidenceProgress}%</b>
                  </div>
                  <div className="intake-progress">
                    <span style={{ transform: `scaleX(${evidenceProgress / 100})` }} />
                  </div>
                  <p className="rail-note">
                    已填 {filled} / {FIELDS.length} 类。
                    <br />
                    进度仅统计填写项，来源和内容仍需核实。
                  </p>
                </div>
              </aside>

              <section className="evidence-editor" aria-labelledby="active-evidence-title">
                <header className="editor-header">
                  <div>
                    <p className="eyebrow">
                      证据工作台 <span aria-hidden="true">/</span> 第 {activeGroup.n} 步
                    </p>
                    <h2 id="active-evidence-title">{activeGroup.title}</h2>
                    <p>{activeGroup.description}</p>
                  </div>
                  <span className="editor-count">
                    {activeGroupFilled}/{activeGroup.fields.length}
                  </span>
                </header>

                <div className="brand-field research-identity">
                  <div className="identity-grid">
                    <div className="field">
                      <label htmlFor="brand">
                        分析对象（品牌） <span className="required">*</span>
                      </label>
                      <input
                        id="brand"
                        readOnly={!!caseContext}
                        value={form.brand}
                        onChange={(event) => updateForm("brand", event.target.value)}
                        placeholder="例如：喜茶"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="project">
                        项目名 <span className="required">*</span>
                      </label>
                      <input
                        id="project"
                        readOnly={!!caseContext}
                        value={form.project}
                        onChange={(event) => updateForm("project", event.target.value)}
                        placeholder="例如：与某 IP 的联名项目"
                      />
                    </div>
                  </div>
                  <div className="research-action-row">
                    <div>
                      <b>公开信息预研究</b>
                      <span>先检索可见事实，再由你复核和补齐。</span>
                    </div>
                    {researchStatus === "loading" ? (
                      <button type="button" className="research-btn" onClick={cancelResearch}>
                        取消检索
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="research-btn"
                        disabled={!canResearch}
                        onClick={() => void researchPublicInfo()}
                      >
                        {researchStatus === "done" ? "重新检索" : "检索并补全"}
                      </button>
                    )}
                  </div>
                  {researchStatus === "loading" && (
                    <div className="research-progress" role="status">
                      <span />
                      <p>正在检索公开网页、微信公众号与小红书线索，并把可核验信息归入证据字段…</p>
                    </div>
                  )}
                  {researchStatus === "error" && (
                    <div className="research-error" role="alert">
                      <b>预研究未完成</b>
                      <span>{researchError}</span>
                    </div>
                  )}
                  {researchStatus === "done" && researchResult && (
                    <div className="research-summary">
                      <div className="research-summary-top">
                        <span className="research-mark">AI</span>
                        <div>
                          <b>公开信息已归类</b>
                          <p>{researchResult.summary}</p>
                        </div>
                      </div>
                      {!!researchResult.searchWarnings?.length && (
                        <div className="research-error" role="status" style={{ marginTop: 8 }}>
                          <b>部分来源检索受限</b>
                          <span>{researchResult.searchWarnings.join("；")}</span>
                        </div>
                      )}
                      {researchTemporalContext?.primaryYear && (
                        <div className="temporal-anchor" title={researchTemporalContext.rationale}>
                          <span>时间</span>
                          <div>
                            <b>{researchTemporalContext.primaryYear} 年</b>
                            <small>
                              项目时间锚点 · {temporalSourceCount} 个来源支持 · 生成时自动校验
                            </small>
                          </div>
                        </div>
                      )}
                      <div className="research-summary-stats">
                        <span>
                          <b>{researchResult.foundCount}</b> 已找到
                        </span>
                        <span>
                          <b>{researchResult.partialCount}</b> 线索有限
                        </span>
                        <span className="missing">
                          <b>{researchResult.missingCount}</b> 待手动补齐
                        </span>
                        <span>
                          <b>{researchResult.sources.length}</b> 条来源
                        </span>
                        {typeof researchResult.quotaRemaining === "number" &&
                          researchResult.quotaRemaining <= 3 && (
                            <span>今日还可检索 {researchResult.quotaRemaining} 次</span>
                          )}
                        {researchReplacedProject && <span>已清除上一项目证据</span>}
                        {(researchReplacedProject || autoFilledKeys.size > 0) && (
                          <button type="button" onClick={undoResearchFill}>
                            {researchReplacedProject ? "恢复上一项目" : "撤销本次补全"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <section className="evidence-group active" key={activeGroup.id}>
                  <div className="evidence-fields">
                    {activeGroup.fields.map((field) => {
                      const researchField = researchResult?.fields[field.key];
                      const fieldSources = researchField
                        ? researchResult?.sources.filter((source) =>
                            researchField.sourceIds.includes(source.id),
                          ) || []
                        : [];
                      return (
                        <div
                          className={`field evidence-field ${researchField ? `research-${researchField.status}` : ""}`}
                          key={field.key}
                        >
                          <label htmlFor={`field-${field.key}`}>
                            <span>{field.label}</span>
                            {autoFilledKeys.has(field.key) && (
                              <em className="autofill-tag">公开检索补全</em>
                            )}
                            {researchField?.status === "missing" && (
                              <em className="manual-tag">待手动补齐</em>
                            )}
                            {researchField?.status === "partial" && (
                              <em className="partial-tag">线索有限</em>
                            )}
                          </label>
                          <textarea
                            id={`field-${field.key}`}
                            rows={field.rows}
                            value={form[field.key]}
                            onChange={(event) => updateForm(field.key, event.target.value)}
                            placeholder={field.placeholder}
                          />
                          {researchField &&
                            researchField.status !== "missing" &&
                            fieldSources.length > 0 && (
                              <div className="field-sources">
                                <span>
                                  {researchField.confidence === "high"
                                    ? "高可信"
                                    : researchField.confidence === "medium"
                                      ? "中可信"
                                      : "低可信"}
                                </span>
                                {fieldSources.map((source) => (
                                  <a
                                    key={source.id}
                                    href={source.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    title={source.snippet}
                                  >
                                    {source.id} ·{" "}
                                    {source.category === "wechat"
                                      ? "公众号"
                                      : source.category === "xiaohongshu"
                                        ? "小红书"
                                        : "网页"}{" "}
                                    · {source.title}
                                  </a>
                                ))}
                              </div>
                            )}
                          {researchField?.status === "missing" && (
                            <p className="manual-hint">
                              公开搜索暂未找到可靠信息，请在这里手动补齐。
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                <footer className="editor-actions">
                  <button
                    type="button"
                    className="text-btn"
                    disabled={activeGroupIndex === 0}
                    onClick={() => setActiveGroupIndex((index) => Math.max(0, index - 1))}
                  >
                    上一步
                  </button>
                  <span>
                    {activeGroupIndex + 1} / {EVIDENCE_GROUPS.length}
                  </span>
                  {activeGroupIndex < EVIDENCE_GROUPS.length - 1 ? (
                    <button
                      type="button"
                      className="next-btn"
                      onClick={() =>
                        setActiveGroupIndex((index) =>
                          Math.min(EVIDENCE_GROUPS.length - 1, index + 1),
                        )
                      }
                    >
                      继续下一步 <b>→</b>
                    </button>
                  ) : (
                    <button type="button" className="next-btn" disabled={!canRun} onClick={analyze}>
                      开始重建 <b>→</b>
                    </button>
                  )}
                </footer>
              </section>

              <aside className="readiness-panel">
                <p className="eyebrow">研究概览</p>
                <div className={`readiness-orb ${canRun ? "ready" : ""}`}>
                  <span>{filled}</span>
                  <small>/ {FIELDS.length} 项证据</small>
                </div>
                <h2>{readinessLabel}</h2>
                <p>日期、数量、来源和消费者原话，比完整但模糊的概括更有价值。</p>

                <dl className="readiness-stats">
                  <div>
                    <dt>分析对象</dt>
                    <dd>{form.brand.trim() || "未填写"}</dd>
                  </div>
                  <div>
                    <dt>项目名称</dt>
                    <dd>{form.project.trim() || "未填写"}</dd>
                  </div>
                  <div>
                    <dt>已覆盖类别</dt>
                    <dd>
                      {
                        EVIDENCE_GROUPS.filter((group) =>
                          group.fields.some((field) => form[field.key]?.trim()),
                        ).length
                      }{" "}
                      / {EVIDENCE_GROUPS.length}
                    </dd>
                  </div>
                  <div>
                    <dt>推断纪律</dt>
                    <dd>推定 / 推测 / 臆测</dd>
                  </div>
                </dl>

                <button
                  className="primary-btn analysis-launch"
                  disabled={!canRun}
                  onClick={analyze}
                >
                  {status === "loading" ? "重建中…" : "用当前证据生成方案"}
                </button>
                {preview && (
                  <p className="research-principle" role="status">
                    当前为预览模式，生成方案与公开检索已暂停。
                  </p>
                )}
                {!caseContext &&
                  !initialEntry &&
                  !researchResult &&
                  !currentEntry &&
                  !result &&
                  filled === 0 &&
                  !form.brand.trim() &&
                  !form.project.trim() && (
                    <button
                      className="secondary-btn sample-btn"
                      onClick={() => {
                        setPreSampleForm({ ...form });
                        projectSwitchSnapshotRef.current = null;
                        unboundEvidenceRef.current = false;
                        setForm(SAMPLE);
                        setActiveGroupIndex(0);
                        setResearchStatus("idle");
                        setResearchResult(null);
                        setResearchError("");
                        setPreResearchForm(null);
                        setAutoFilledKeys(new Set());
                        setAutoFilledValues({});
                        setResearchReplacedProject(false);
                        saveStored(accountFormKey, SAMPLE);
                        saveStored(accountResearchKey, null);
                        saveStored(accountResearchIdentityKey, {
                          brand: SAMPLE.brand,
                          project: SAMPLE.project,
                        });
                      }}
                    >
                      载入示例数据
                    </button>
                  )}
                {preSampleForm && (
                  <button
                    type="button"
                    className="secondary-btn sample-btn"
                    onClick={() => {
                      setForm(preSampleForm);
                      saveStored(accountFormKey, preSampleForm);
                      setPreSampleForm(null);
                    }}
                  >
                    撤销载入示例
                  </button>
                )}
                <div className="research-principle">
                  <span>保持怀疑，也是一种洞察。</span>
                  <p>每个推断都会保留置信标记、证据缺口与可能的矛盾。</p>
                </div>
              </aside>
            </div>
          ) : (
            <section className="brief-workspace" aria-live="polite">
              <header className="brief-workspace-header">
                <button type="button" onClick={() => setWorkspaceMode("evidence")}>
                  ← 返回编辑证据
                </button>
                <div>
                  <span>{form.brand || result?.brand || "AUSPEX"}</span>
                  <b>
                    {status === "done"
                      ? "方案已重建"
                      : status === "loading"
                        ? "正在推演"
                        : pendingResumeJob
                          ? "可恢复任务"
                          : "需要重试"}
                  </b>
                </div>
              </header>
              <div className="output-pane">
                {exportNotice && (
                  <div className="research-error" role="alert" style={{ marginBottom: 12 }}>
                    <b>导出提示</b>
                    <span>{exportNotice}</span>
                  </div>
                )}
                {status === "idle" && <EmptyState />}
                {status === "loading" && (
                  <LoadingState
                    progress={generationProgress}
                    phase={generationPhase}
                    stageLabel={stageLabel}
                    elapsedSeconds={elapsedSeconds}
                    onCancel={cancelAnalysis}
                  />
                )}
                {status === "error" && (
                  <div className="error-card">
                    <h2>{pendingResumeJob ? "继续未完成的任务" : "重建未完成"}</h2>
                    <p>{error.message}</p>
                    <small>{error.hint}</small>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                      <button onClick={analyze}>
                        {pendingResumeJob || error.message.includes("暂停")
                          ? "继续恢复任务"
                          : "重新生成"}
                      </button>
                      {pendingResumeJob && (
                        <button type="button" className="secondary-btn" onClick={discardPendingJob}>
                          放弃此任务
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {status === "done" && result && (
                  <ResultView
                    references={references}
                    key={currentEntry?.id || `${result.brand}-${result.campaign_name}`}
                    result={result}
                    copyLabel={copyLabel}
                    onCopy={copyResult}
                    onExportPdf={exportPdf}
                    onExportMarkdown={exportMarkdown}
                    onReset={resetAnalysis}
                  />
                )}
              </div>
            </section>
          ))}
      </main>
    </div>
  );
}

export type { HistoryEntry } from "./workbench/types";

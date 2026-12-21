import type { TemporalContext } from "../temporal-facts";
export type FormState = Record<string, string> & { brand: string; project: string };

export type Confidence = "推定" | "推测" | "臆测";

export type PlanSection = {
  n?: string;
  id?: string;
  title: string;
  confidence?: Confidence;
  conclusion?: string;
  content?: string;
  reasoning?: string[];
  evidence?: string[];
  inputReferences?: import("../../shared/section-references.ts").SectionReference[];
  unknowns?: string[];
};

export type Objective = {
  rank?: number;
  objective: string;
  rationale?: string;
  confidence?: Confidence;
};

export type AudienceSegment = {
  name: string;
  profile?: string;
  tension?: string;
  trigger?: string;
  channels?: string;
  confidence?: Confidence;
};

export type RolloutPhase = {
  phase: string;
  timing?: string;
  objective?: string;
  channels?: string;
  content?: string;
  weight?: string;
  confidence?: Confidence;
};

export type ActivationModule = {
  module: string;
  role?: string;
  execution?: string;
  confidence?: Confidence;
};

export type BriefResult = {
  plan_version?: string;
  brand?: string;
  campaign_name?: string;
  overall_confidence?: "high" | "medium" | "low";
  executive_summary?: string;
  summary?: string;
  project_snapshot?: {
    project_type?: string;
    timing?: string;
    budget_level?: string;
    inferred_theme?: string;
    core_mechanism?: string[];
  };
  business_objectives?: Objective[];
  strategy_architecture?: {
    core_opportunity?: string;
    master_idea?: string;
    narrative_logic?: string;
    product_story?: string;
    experience_role?: string;
  };
  sections?: PlanSection[];
  audience_segments?: AudienceSegment[];
  rollout?: RolloutPhase[];
  activation_modules?: ActivationModule[];
  coherence?: { consistent?: string[]; contradictions?: string[] };
  signal_noise?: { signal?: string[]; noise?: string[] };
  hidden_flags?: string[];
  intel_value?: string;
};

export type HistoryEntry = {
  id: string;
  createdAt: string;
  brand: string;
  campaignName: string;
  overallConfidence: "high" | "medium" | "low";
  form: FormState;
  result: BriefResult;
};

export type ResearchSource = {
  id: string;
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  category?: "wechat" | "xiaohongshu" | "web";
  query?: string;
};

export type ResearchField = {
  status: "found" | "partial" | "missing";
  value: string;
  confidence: "high" | "medium" | "low";
  sourceIds: string[];
};

export type ResearchResult = {
  brand: string;
  project: string;
  summary: string;
  fields: Record<string, ResearchField>;
  sources: ResearchSource[];
  foundCount: number;
  partialCount: number;
  missingCount: number;
  searchedAt: string;
  searchProvider?: "deepseek";
  searchWarnings?: string[];
  temporalContext?: TemporalContext;
  quotaRemaining?: number;
};

export type EvidenceField = {
  key: string;
  label: string;
  placeholder: string;
  rows: number;
};

export type GenerationPhase = "preparing" | "foundation" | "strategy" | "activation" | "validating";

export type PlanJob = {
  jobId: string;
  conversationId: string;
  status: "pending" | "running" | "completed" | "failed";
  token: string;
  resumed: boolean;
  inputHash: string;
  restarted?: boolean;
};

export type PendingPlanJob = {
  jobId: string;
  conversationId: string;
  inputHash: string;
  evidenceHash: string;
  userMessage: string;
  createdAt: string;
};

export type AgentEvent = {
  type: string;
  data: Record<string, unknown>;
};

export const GENERATION_STAGES = [
  { at: 0, label: "校准证据与事实边界" },
  { at: 18, label: "建立事实底座与目标候选" },
  { at: 43, label: "推导机会点与策略主线" },
  { at: 69, label: "还原玩法、传播与证据审计" },
  { at: 89, label: "组装完整方案并校验结构" },
];

export const CONFIDENCE_LABEL = { high: "还原度高", medium: "还原度中", low: "还原度低" };

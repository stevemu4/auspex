import type { CaseRecord } from "../../../lib/archive/domain";
/** AUSPEX 档案柜 · 数据契约（与现有业务对接时，只需把后端数据映射成这些类型） */

export type SourceKind =
  | "图片材料"
  | "链接材料"
  | "文字材料"
  | "官方公告"
  | "社媒帖子"
  | "门店实拍"
  | "电商页面"
  | "媒体报道"
  | "小程序截图";

export interface SourceItem {
  /** 卷内唯一，如 "S1"，动作与推测通过它引用来源 */
  id: string;
  label?: string;
  kind: SourceKind;
  title: string;
  publisher: string;
  /** ISO 日期 */
  date: string;
  url?: string;
  note?: string;
}

/** 已记录动作：只写可被来源证明的事实 */
export interface RecordedAction {
  id: string;
  date: string;
  text: string;
  sourceIds: string[];
}

/**
 * 分析判断的确定程度，由强到弱：
 * - presumed   推定：多份来源相互印证，可作为工作假设
 * - speculative 推测：有迹象支持，但缺少直接证据
 * - conjecture 臆测：仅凭经验或单一迹象，需回验
 */
export type InferenceLevel = "presumed" | "speculative" | "conjecture";

export interface Inference {
  verification?: string;
  citationWarning?: string;
  id: string;
  level: InferenceLevel;
  text: string;
  /** 这条判断依据的是什么（用平实的话写出推理链） */
  basis: string;
  sourceIds: string[];
}

export type VerificationStatus = "verified" | "partial" | "pending" | "unverifiable";

export interface Verification {
  status: VerificationStatus;
  checkedAt?: string;
  note: string;
}

export interface MarketingCase {
  record?: CaseRecord;
  importedRecord?: Pick<CaseRecord, "id" | "imported" | "material" | "evidence">;
  tableStatus?: string;
  dateLabel?: string;
  loadState?: "loading" | "ready" | "error";
  loadError?: string;
  sourceCount?: number;
  id: string;
  title: string;
  /** 开始日期（ISO） */
  date: string;
  endDate?: string;
  activityType: string;
  summary: string;
  actions: RecordedAction[];
  sources: SourceItem[];
  inferences: Inference[];
  verification: Verification;
  /** thin = 材料不足，阅读页会给出补料入口 */
  materialStatus: "sufficient" | "thin";
}

export interface Dossier {
  id: string;
  brand: string;
  category: string;
  /** 卷夹主色（半透明卷夹的底色），建议中低饱和度 */
  tint: string;
  /** 卷夹标签在顶边的横向位置 0–1，不填则自动错位 */
  tabOffset?: number;
  /** 演示数据标记，true 时卷夹内页会盖“虚构”印 */
  fictional?: boolean;
  caseCount?: number;
  caseListState?: "loading" | "ready" | "error";
  cases: MarketingCase[];
}

export interface CaseRef {
  dossierId: string;
  caseId: string;
}

export interface ArchiveRoomProps {
  onBrandRequest?: (brandId: string) => void;
  onBrandPrefetch?: (brandId: string) => void;
  onCaseRequest?: (caseId: string) => void;
  dossiers: Dossier[];
  /** 初始选中的卷夹 */
  initialDossierId?: string;
  /** 顶部统计文案等可选覆盖 */
  title?: string;
  /** “打开完整案卷” —— 跳转到现有案卷详情页 */
  onOpenFullCase?: (ref: CaseRef) => void;
  /** “分析方案” —— 带着当前案例进入分析方案 */
  onAnalyze?: (ref: CaseRef) => void;
  /** “投料” —— 顶部按钮不带参数；材料不足页的“补充材料”会带上案例 */
  onIntake?: (ref?: CaseRef) => void;
  /** 卷夹完全展开 / 完全归位时回调，便于同步路由或埋点 */
  onDossierOpen?: (dossierId: string) => void;
  onDossierClose?: (dossierId: string) => void;
  /** 选中（翻到）某份卷夹时回调 */
  onSelect?: (dossierId: string) => void;
}

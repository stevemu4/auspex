"use client";
import { GENERATION_STAGES, type GenerationPhase } from "./types";
export function EmptyState() {
  return (
    <div className="empty-state plan-empty">
      <div className="empty-mark">完整方案重建</div>
      <h1>不是把动作归类，而是把一整套营销方案的推导链重新拼出来。</h1>
      <p>
        从项目背景与目标出发，穿过市场、人群和机会点，继续还原主题、产品叙事、体验玩法与分阶段传播矩阵。
      </p>
      <div className="plan-flow" aria-label="方案推导链">
        {["公开触点", "洞察", "机会点", "策略", "主题与玩法", "传播矩阵", "证据审计"].map(
          (item, index) => (
            <div key={item}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {item}
            </div>
          ),
        )}
      </div>
      <div className="principles">
        完整，不等于武断：每一章仍会标出 <b>推定 / 推测 / 臆测</b>，并把{" "}
        <b>证据、缺口、矛盾与噪声</b> 放在结论旁边。
      </div>
    </div>
  );
}

export function LoadingState({
  progress,
  phase,
  stageLabel,
  elapsedSeconds = 0,
  onCancel,
}: {
  progress: number;
  phase: GenerationPhase;
  stageLabel?: string;
  elapsedSeconds?: number;
  onCancel?: () => void;
}) {
  const safeProgress = Math.min(100, Math.max(0, Math.round(progress)));
  const activeIndex = GENERATION_STAGES.reduce(
    (current, stage, index) => (safeProgress >= stage.at ? index : current),
    0,
  );
  const phaseCopy = {
    preparing: "正在校准证据与准备推演",
    foundation: "正在建立事实底座与目标候选",
    strategy: "正在推导机会点与策略主线",
    activation: "正在还原玩法、传播与证据审计",
    validating: "正在组装完整方案并校验结构",
  } satisfies Record<GenerationPhase, string>;
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const elapsedText =
    elapsedSeconds > 0
      ? `已耗时 ${mins > 0 ? `${mins} 分 ` : ""}${String(secs).padStart(2, "0")} 秒`
      : "正在启动";
  const caption =
    "每完成一个阶段都会自动保存进度，刷新或稍后重试可从当前阶段续跑，不重复消耗额度。";

  return (
    <div className={`loading-state generation-loading phase-${phase}`}>
      <div className="loading-status-head">
        <div>
          <span>进度已保存，可恢复 · {elapsedText}</span>
          <h2>{stageLabel || phaseCopy[phase]}</h2>
        </div>
        <strong>
          {safeProgress}
          <small>%</small>
        </strong>
      </div>
      <div
        className="loading-track"
        role="progressbar"
        aria-label="方案生成进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={safeProgress}
      >
        <span style={{ transform: `scaleX(${safeProgress / 100})` }} />
      </div>
      <p className="loading-caption">{caption}</p>
      <div className="loading-steps">
        {GENERATION_STAGES.map((stage, index) => (
          <div
            key={stage.label}
            className={`loading-step ${index === activeIndex ? "active" : index < activeIndex ? "done" : ""}`}
          >
            <i aria-hidden="true">
              {index < activeIndex ? "✓" : String(index + 1).padStart(2, "0")}
            </i>
            <span>{stage.label}</span>
          </div>
        ))}
      </div>
      {onCancel && (
        <div style={{ marginTop: 16 }}>
          <button type="button" className="secondary-btn" onClick={onCancel}>
            停止生成
          </button>
        </div>
      )}
    </div>
  );
}

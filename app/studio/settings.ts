export const models = { "gpt-6.2-sol": "GPT-6.2 Sol", "gpt-6.2-astra": "GPT-6.2 Astra" };
export const efforts = { low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高" };
export const outputs = { auto: "自动判断", text: "仅对话", image: "生图" };
export type Settings = {
  model: keyof typeof models;
  effort: keyof typeof efforts;
  output: keyof typeof outputs;
};
export const defaults: Settings = { model: "gpt-6.2-sol", effort: "medium", output: "auto" };

/** Short labels for tight toolbars; the full names above stay the accessible names. */
export const modelShort: Record<Settings["model"], string> = {
  "gpt-6.2-sol": "Sol",
  "gpt-6.2-astra": "Astra",
};
export const outputShort: Record<Settings["output"], string> = {
  auto: "自动",
  text: "对话",
  image: "生图",
};
/** One-line explanations shown in the picker. They describe what the local preview does. */
export const outputHints: Record<Settings["output"], string> = {
  auto: "按你说的内容决定回文字还是出图",
  text: "只回文字；提到画图时给构图建议",
  image: "每次都出一张海报样稿",
};

export function readSettings(saved?: Partial<Settings>, legacyImage = false): Settings {
  return {
    model: saved?.model && Object.hasOwn(models, saved.model) ? saved.model : defaults.model,
    effort: saved?.effort && Object.hasOwn(efforts, saved.effort) ? saved.effort : defaults.effort,
    output:
      saved?.output && Object.hasOwn(outputs, saved.output)
        ? saved.output
        : legacyImage
          ? "image"
          : "auto",
  };
}

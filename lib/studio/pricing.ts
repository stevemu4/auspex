export type StudioRates = {
  solInput: number | null;
  solOutput: number | null;
  astraInput: number | null;
  astraOutput: number | null;
  image: number | null;
};
export const emptyRates: StudioRates = {
  solInput: null,
  solOutput: null,
  astraInput: null,
  astraOutput: null,
  image: null,
};
type PricingConfig = { baseUrl: string; sol: string; astra: string; rates?: StudioRates };
export function readRates(raw: unknown): StudioRates {
  if (!raw || typeof raw !== "object") throw Error("INVALID_FIELDS");
  const parsed = { ...emptyRates };
  for (const k of Object.keys(parsed) as (keyof StudioRates)[]) {
    const value = (raw as Record<string, unknown>)[k];
    if (value === null) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100000)
      throw Error("INVALID_FIELDS");
    parsed[k] = value;
  }
  return parsed;
}
// Prices are CNY per million tokens and CNY per generated image.
export function studioEstimate(
  c: PricingConfig,
  model: string,
  input: number | null,
  output: number | null,
  images: number,
  tier?: "sol" | "astra",
) {
  if (input === null || output === null) return null;
  const key = tier ?? (model === c.sol ? "sol" : model === c.astra ? "astra" : null);
  if (!key || c[key] !== model) return null;
  const official = c.baseUrl === "https://api.openai.com/v1";
  const fallback =
    official && model === "gpt-6.2-sol"
      ? [16, 80]
      : official && model === "gpt-6.2-astra"
        ? [64, 320]
        : [];
  const a = c.rates?.[key === "sol" ? "solInput" : "astraInput"] ?? fallback[0];
  const b = c.rates?.[key === "sol" ? "solOutput" : "astraOutput"] ?? fallback[1];
  const image = c.rates?.image;
  if (a == null || b == null || (images && image == null)) return null;
  const n = Math.round((input * a + output * b) * 1000 + images * (image ?? 0) * 1e9);
  return Number.isSafeInteger(n) ? n : null;
}

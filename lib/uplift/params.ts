import { holidays2027 } from "../../shared/holidays.ts";
import { plusDays } from "./types.ts";
export const params = {
  window: 42,
  minSamples: 4,
  rampDays: 60,
  minBase: 80000,
  minLift: 1.6,
  minExcess: 150000,
  cityStores: 5,
  catchLift: 1.4,
  catchHit: 1.3,
  catchShare: 0.6,
  coverage: 0.7,
  minEvents: 3,
};
// State Council holiday notices for 2025 and 2026. Sales are stored in fen.
const ranges = [
  ...holidays2027.map(
    ([start, end]) => ["2027-" + start, Number(end.slice(3)) - Number(start.slice(3)) + 1] as const,
  ),
  ["2025-01-01", 1],
  ["2025-01-28", 8],
  ["2025-04-04", 3],
  ["2025-05-01", 5],
  ["2025-05-31", 3],
  ["2025-10-01", 8],
  ["2026-01-01", 3],
  ["2026-02-15", 9],
  ["2026-04-04", 3],
  ["2026-05-01", 5],
  ["2026-06-19", 3],
  ["2026-09-25", 3],
  ["2026-10-01", 7],
] as const;
export const holidays = new Set(
  ranges.flatMap(([day, count]) => Array.from({ length: count }, (_, i) => plusDays(day, i))),
);
export const algorithmVersion = "same-store-1.0-cn2027";

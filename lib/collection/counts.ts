import { reviewGroup } from "./review-status.ts";
import type { Summary } from "./review-status.ts";
export function collectionCounts(items: Summary[]) {
  const counts = { automatic: 0, waiting: 0, conflict: 0, imported: 0 };
  for (const item of items) {
    if (item.imageState === "delegated") continue;
    const group = reviewGroup(item);
    if (Object.hasOwn(counts, group)) counts[group as keyof typeof counts]++;
  }
  return counts;
}

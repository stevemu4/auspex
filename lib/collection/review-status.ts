import type { NewsItem } from "./state.ts";
export type Summary = Pick<NewsItem, "id" | "capturedAt" | "status" | "imageState"> & {
  verification?: Pick<NonNullable<NewsItem["verification"]>, "state">;
};
export function reviewGroup(n: Summary) {
  if (n.status === "queued") return "automatic";
  if (n.status !== "review" && n.status !== "error") return n.status;
  return n.verification?.state === "conflict"
    ? "conflict"
    : n.verification?.state === "waiting"
      ? "waiting"
      : "automatic";
}

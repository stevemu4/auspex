import type { NewsItem } from "./state.ts";
export function reviewGroup(n: NewsItem) {
  if (n.status === "queued") return "automatic";
  if (n.status !== "review" && n.status !== "error") return n.status;
  return n.verification?.state === "conflict"
    ? "conflict"
    : n.verification?.state === "waiting"
      ? "waiting"
      : "automatic";
}

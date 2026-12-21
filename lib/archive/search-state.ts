import { caseTypes } from "./domain.ts";
export function readSearch(params: Pick<URLSearchParams, "get">) {
  return {
    query: params.get("q") || "",
    type: caseTypes.find((t) => t === params.get("type")) ?? "全部",
  };
}
export function archiveSearchUrl(query: string, type: string, id?: string) {
  const params = new URLSearchParams();
  if (id) params.set("from", "ask");
  if (query.trim()) params.set("q", query.trim());
  if (caseTypes.some((t) => t === type)) params.set("type", type);
  return (
    (id ? "/c/" + encodeURIComponent(id) : "/ask") + (params.size ? "?" + params.toString() : "")
  );
}

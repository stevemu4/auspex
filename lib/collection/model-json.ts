/** Recover container delimiters only (missing closers or one repeated trailing closer). String contents, numbers and evidence are never rewritten. */
export function modelJson(raw: string): unknown {
  if (typeof raw !== "string" || raw.length > 100000) throw Error("MODEL_SCHEMA");
  let text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const start = text.indexOf("{");
  if (start < 0) throw Error("MODEL_SCHEMA");
  text = text.slice(start);
  // Preserve the existing tolerance for surrounding explanatory prose.
  const end = text.lastIndexOf("}");
  if (end >= 0 && text.slice(end + 1).trim() && !/[{[\]}]/.test(text.slice(end + 1))) {
    try {
      return JSON.parse(text.slice(0, end + 1));
    } catch {
      /* Only a complete root may be followed by prose. Never truncate a partial value. */
    }
  }
  try {
    return JSON.parse(text);
  } catch {
    /* Handle a missing closing container without editing any value. */
  }
  const stack: string[] = [];
  let result = "",
    quoted = false,
    escaped = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (closed) {
      if (!/\s/.test(char)) throw Error("MODEL_SCHEMA");
      continue;
    }
    if (quoted) {
      result += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') {
      quoted = true;
      result += char;
      continue;
    }
    if (char === "{" || char === "[") {
      stack.push(char === "{" ? "}" : "]");
      result += char;
      continue;
    }
    if (char === "}" || char === "]") {
      // One repeated trailing closer is unambiguous only when the remaining suffix
      // exactly closes the current stack. Never discard values or repair internal ownership.
      if (
        stack.at(-1) !== char &&
        result.trimEnd().endsWith(char) &&
        text.slice(i + 1).replace(/\s/g, "") === [...stack].reverse().join("")
      )
        continue;
      if (!stack.includes(char)) throw Error("MODEL_SCHEMA");
      while (stack.at(-1) !== char) result += stack.pop();
      stack.pop();
      result += char;
      if (!stack.length) closed = true;
      continue;
    }
    result += char;
  }
  // Never turn a truncated value/string into apparently complete evidence.
  if (quoted || escaped || !/[}\]]\s*$/.test(result)) throw Error("MODEL_SCHEMA");
  while (stack.length) result += stack.pop();
  try {
    return JSON.parse(result);
  } catch {
    throw Error("MODEL_SCHEMA");
  }
}

const partial =
  /^(?:\d{4}|(?:0?[1-9]|1[0-2])(?:月)?|(?:0?[1-9]|1[0-2])[-/.月](?:0?[1-9]|[12]\d|3[01])(?:[日号])?)$/;
const month = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Unsupported precision stays in the note, not in a fabricated calendar date. */
export function normalizePhaseDate(e: Record<string, unknown>) {
  if (e.note != null && typeof e.note !== "string") throw Error("MODEL_SCHEMA");
  const notes: string[] = [];
  for (const k of ["date", "end", "month"]) {
    if (e[k] === null) {
      delete e[k];
      continue;
    }
    if (typeof e[k] !== "string" || !e[k]) continue;
    const value = e[k] as string;
    if (k === "date" && month.test(value)) {
      if (e.month && e.month !== value) throw Error("MODEL_SCHEMA");
      e.month = value;
      delete e.date;
      continue;
    }
    const validEnd =
      k === "end" &&
      !e.date &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value + "T00:00:00Z")) &&
      new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
    if (partial.test(value) || validEnd) {
      notes.push(`${k}=${value}`);
      delete e[k];
    }
  }
  if (notes.length) {
    e.note = [e.note || "", `原始时间精度不足（${notes.join("；")}），待核。`]
      .filter(Boolean)
      .join(" ");
    e.status = "unverified";
  }
}

const object = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
/** Protocol diagnostics contain paths/counts only, never source text or invented corrections. */
export function modelShapeIssues(raw: string) {
  let root: Record<string, unknown> | null;
  try {
    root = object(modelJson(raw));
  } catch {
    return ["根对象不是完整JSON；必须闭合所有容器和字符串"];
  }
  if (!root) return ["根必须是JSON对象"];
  const issues: string[] = [];
  const phaseIssues = (p: Record<string, unknown> | null, path: string) => {
    if (!p) {
      issues.push(path + "必须是对象");
      return;
    }
    if (typeof p.calendar !== "boolean")
      issues.push(path + ".calendar缺少必填布尔值，只能true或false");
    for (const key of ["brand", "category", "title"])
      if (typeof p[key] !== "string") issues.push(path + "." + key + "缺少必填字符串");
    const quotes = object(p.quotes);
    for (const key of ["title", "date", "detail"])
      if (typeof quotes?.[key] !== "string")
        issues.push(path + ".quotes." + key + "缺少必填字符串");
    if (!Array.isArray(p.events)) {
      issues.push(path + ".events必须是数组");
      return;
    }
    p.events.forEach((e, i) => {
      const v = object(e);
      if (!v?.kind) issues.push(`${path}.events[${i}].kind缺少阶段枚举`);
      if (!v?.status) issues.push(`${path}.events[${i}].status缺少recorded/planned/unverified状态`);
    });
  };
  if ("decision" in root) {
    if (!Array.isArray(root.activities)) return ["activities必须是数组"];
    root.activities.forEach((entry, i) => {
      const a = object(entry),
        p = object(a?.proposal),
        path = `activities[${i}]`;
      phaseIssues(p, path + ".proposal");
      if (!a) return;
      for (const key of ["eventProofs", "fieldProofs", "targetId", "relationReason"])
        if (p && key in p) issues.push(`${path}.${key}必须与proposal同级，不能放在proposal内`);
      const proof = a.eventProofs ?? p?.eventProofs;
      if (!Array.isArray(proof)) issues.push(path + ".eventProofs必须是数组");
      else if (Array.isArray(p?.events) && proof.length !== p.events.length)
        issues.push(
          `${path}.eventProofs有${proof.length}项，但proposal.events只有${p.events.length}项；必须同长度且逐阶段一一对应。不要把一个阶段拆成多个证据对象；年份说明放在该对象yearQuote内，不能制造新阶段来凑数`,
        );
    });
  } else phaseIssues(root, "proposal");
  return issues.length
    ? issues.slice(0, 12)
    : ["检查所有必填字段的类型、枚举、日期精度和长度，严格遵守最初结构"];
}
/** Lift unmistakably misplaced metadata only; conflicting copies remain a schema error. */
export function normalizeReviewActivity(a: Record<string, unknown>) {
  const p = object(a.proposal);
  if (!p) return;
  for (const key of ["eventProofs", "fieldProofs", "targetId", "relationReason"])
    if (key in p) {
      if (key in a && JSON.stringify(a[key]) !== JSON.stringify(p[key]))
        throw Error("MODEL_SCHEMA");
      a[key] = p[key];
      delete p[key];
    }
}

import { inCalendarMonth } from "../archive/calendar-view.ts";
import type { CaseSummary, CaseRecord } from "../archive/domain.ts";
function norm(s: string) {
  return s.normalize("NFKC").toLowerCase().trim();
}
export function parseQuestion(text: string, now = Date.now()) {
  let q = norm(text);
  const relative = q.match(/(?:最近|过去|近)(半年|一年|三个月|一个月|一周|\d{1,3}天)?/);
  const period = relative?.[1];
  const days =
    period === undefined
      ? 90
      : period.endsWith("天")
        ? Number.parseInt(period)
        : ({ 半年: 183, 一年: 365, 三个月: 90, 一个月: 30, 一周: 7 } as Record<string, number>)[
            period
          ];
  const today = new Date(now + 28800000).toISOString().slice(0, 10);
  const since = relative
    ? new Date(Date.parse(today) - (Math.max(1, days) - 1) * 86400000).toISOString().slice(0, 10)
    : "";
  q = q.replace(relative?.[0] || "", "");
  const terms = Array.from(
    new Set(
      q
        .replace(
          /帮我找一下|帮我找|有没有|都怎么做|怎么做|有哪些|哪些品牌|什么品牌|品牌都|品牌用过|用了|做什么|一般定多少钱|一般多少|多少钱|适合做|推荐一下|找一找|做过|用过|的案例|的活动|的联名|的周边|的包材|周边好|品牌(?=都|怎么|做|有|$)/gu,
          (w) =>
            w.startsWith("的") && !["的案例", "的活动"].includes(w)
              ? " " + w.slice(1)
              : w === "周边好"
                ? " 周边 "
                : " ",
        )
        .replace(/(春节|中秋|圣诞|七夕|联名|上新|双杯|门槛|周边|保温袋|纸袋|杯套|包材)/gu, " $1 ")
        .split(/[\s,。?、/!]+/u)
        .filter(Boolean),
    ),
  );
  return { terms, since, today, relative: relative?.[0] };
}
export function findCases(
  cases: CaseSummary[],
  question: string,
  extras?: Map<string, string>,
  now = Date.now(),
) {
  const { terms, since, today } = parseQuestion(question, now);
  if (question.trim() && !terms.length && !since) return [];
  return cases
    .filter((c) => {
      if (since && (!c.start || c.start < since || c.start > today)) return false;
      const text = norm(
        [
          c.brandName,
          c.category,
          c.title,
          c.type,
          c.mechanic,
          c.threshold,
          c.ip?.name,
          c.ip?.kind,
          ...(c.merch || []),
          ...(c.platforms || []),
          c.campaign?.context,
          c.start,
          extras?.get(c.id),
        ]
          .filter(Boolean)
          .join(" "),
      );
      return terms.every((t) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(t)
          ? inCalendarMonth(c, t)
          : t === "周边"
            ? !!c.merch?.length || /周边|纸袋|杯套|徽章/.test(text)
            : t === "门槛"
              ? !!c.threshold || /满\d|门槛/.test(text)
              : text.includes(t),
      );
    })
    .sort((a, b) => (b.start || "").localeCompare(a.start || "") || a.id.localeCompare(b.id));
}
// Distinct hosts and digests only give a lower-level provenance check, never proof of independence.
export function provenance(records: (CaseRecord | null | undefined)[]) {
  const hashes = new Set<string>(),
    sources = new Map<string, string>();
  for (const c of records) {
    if (!c) continue;
    const refs = new Set(c.facts.filter((f) => f.confirmedBy).flatMap((f) => f.evidenceIds));
    for (const e of c.evidence) {
      if (!refs.has(e.id) || !e.url || !e.sha256 || hashes.has(e.sha256)) continue;
      try {
        const u = new URL(e.url);
        if (!/^https?:$/.test(u.protocol)) continue;
        sources.set(c.id, u.hostname.replace(/^www\./, ""));
        hashes.add(e.sha256);
        break;
      } catch {
        continue;
      }
    }
  }
  return sources;
}

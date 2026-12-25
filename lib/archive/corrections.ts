import {
  caseTypes,
  validDate,
  type CaseRecord,
  type Brand,
  type CampaignEvent,
  type Fact,
} from "./domain.ts";

export function phaseEnd(events: CampaignEvent[], start: string) {
  const rows = events.filter((e) => e.kind !== "报道");
  const e = rows[0];
  if (
    rows.length !== 1 ||
    !e ||
    e.status !== "recorded" ||
    !e.end ||
    !validDate(e.end) ||
    !validDate(start) ||
    e.end < start
  )
    return;
  return e.end;
}
export function reviewDate(end?: string) {
  return end && validDate(end)
    ? new Date(Date.parse(end) + 30 * 86400000).toISOString().slice(0, 10)
    : undefined;
}
export function correctCase(c: CaseRecord, b: Record<string, unknown>, brands: Brand[]) {
  const brand = brands.find((x) => x.id === b.brandId);
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const start = typeof b.start === "string" ? b.start : "";
  const end = typeof b.end === "string" ? b.end : "";
  const type = caseTypes.find((k) => k === b.type);
  if (
    !brand ||
    !title ||
    title.length > 160 ||
    !type ||
    typeof b.start !== "string" ||
    typeof b.end !== "string" ||
    (!start && !!c.start) ||
    (start && !validDate(start)) ||
    (end && (!validDate(end) || end < start || !start))
  )
    throw Error("INVALID_FIELDS");
  if (
    title === c.title &&
    brand.id === c.brandId &&
    type === c.type &&
    start === c.start &&
    end === (c.end || "")
  )
    throw Error("INVALID_FIELDS:内容没有变化，无需保存");
  const datesChanged = start !== c.start || end !== (c.end || "");
  if (datesChanged && c.campaign) {
    const phases = c.campaign.events.filter((e) => e.kind !== "报道");
    if (phases.length === 1 && phases[0].date === c.start) {
      phases[0].date = start;
      phases[0].end = end || undefined;
      phases[0].status = "unverified";
    } else if (phases.length) {
      throw Error("PHASE_DATE_CONFLICT");
    }
  }
  if (c.campaign && c.campaign.category === c.type) c.campaign.category = type;
  Object.assign(c, {
    title,
    brandName: brand.name,
    brandId: brand.id,
    category: brand.category,
    type,
    start,
    end: end || undefined,
  });
  c.signal ??= { reportPublished: false };
  if (datesChanged) {
    c.dateBasis = "待核实";
    c.signal.reviewDueAt = c.runs.length ? reviewDate(end) : undefined;
  }
  if (c.runs.length) {
    for (const i of c.runs.at(-1)!.inferences) i.needsReview = true;
    delete c.signal.reviewedAt;
  }
}
const groups = [
  ["门槛", "购买门槛", "参与门槛", "threshold"],
  ["机制", "营销机制", "营销机制／权益", "mechanic", "门槛与权益"],
  ["周边", "周边产品", "周边 / 物料"],
  ["平台", "传播与渠道", "渠道／线下动作", "传播渠道"],
  ["联名对象", "联名 IP", "ip"],
];
export function conflicts(facts: Fact[], f: Fact) {
  const group = groups.find((g) => g.includes(f.key));
  return (
    !!group &&
    facts.some(
      (x) => x !== f && x.confirmedBy && group.includes(x.key) && x.value.trim() !== f.value.trim(),
    )
  );
}
export function reconcile(c: CaseRecord, f: Fact, confirm: boolean) {
  const g = groups.findIndex((keys) => keys.includes(f.key));
  if (g < 0) return;
  if (confirm) {
    // Confirming a replacement is explicit. Preserve the earlier passage as a candidate.
    for (const other of c.facts)
      if (
        other.id !== f.id &&
        groups[g].includes(other.key) &&
        other.confirmedBy &&
        other.value !== f.value
      )
        delete other.confirmedBy;
  } else if (f.confirmedBy) {
    if (g === 0) delete c.threshold;
    if (g === 1) delete c.mechanic;
    if (g === 2) c.merch = [];
    if (g === 3) c.platforms = [];
    if (g === 4) delete c.ip;
  }
}

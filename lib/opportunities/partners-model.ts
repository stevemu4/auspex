export const partnerTypes = ["IP", "授权代理", "场地", "主办方"] as const;
export type PartnerType = (typeof partnerTypes)[number];

export type PartnerFields = {
  name: string;
  type: PartnerType;
  organization: string;
  aliases: string;
  scope: string;
  contactLabel: string;
  contactUrl: string;
  latestCooperation: string;
  cooperationSource: string;
  rightsToConfirm: string;
  scheduleToConfirm: string;
  sourceTitle: string;
  sourceUrl: string;
  verifiedOn: string;
};
export type PartnerExample = {
  caseId: string;
  brand: string;
  date: string;
  action: string;
  url: string;
};
export type PartnerResource = { id: string; fields: PartnerFields; examples: PartnerExample[] };

export function blankPartner(): PartnerFields {
  return {
    name: "",
    type: "IP",
    organization: "",
    aliases: "",
    scope: "",
    contactLabel: "",
    contactUrl: "",
    latestCooperation: "",
    cooperationSource: "",
    rightsToConfirm: "",
    scheduleToConfirm: "",
    sourceTitle: "",
    sourceUrl: "",
    verifiedOn: "",
  };
}

export function publicWebLink(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function partnerError(fields: PartnerFields) {
  if (!fields.name.trim() || !fields.sourceTitle.trim()) return "请填写资源名称和来源标题。";
  if (!publicWebLink(fields.sourceUrl)) return "请填写可打开的来源网页地址。";
  if (fields.contactUrl && !publicWebLink(fields.contactUrl))
    return "商务入口需使用机构公开网页地址。";
  if (fields.latestCooperation.trim() || fields.cooperationSource.trim()) {
    if (!fields.latestCooperation.trim() || !publicWebLink(fields.cooperationSource)) {
      return "填写饮品合作记录时，请同时附上能核对这次合作的来源网页。";
    }
  }
  return "";
}

export function mergePartners(
  catalog: readonly PartnerResource[],
  updates: readonly { id: string; fields: Record<string, string> }[],
) {
  const active = new Map(catalog.map((p) => [p.id, p]));
  for (const { id, fields } of updates) {
    if (!fields.name || !partnerTypes.some((type) => type === fields.type)) continue;
    if (id.startsWith("partner-") && !active.has(id)) continue;
    const complete = { ...blankPartner(), ...fields, type: fields.type as PartnerType };
    active.set(id, { id, fields: complete, examples: active.get(id)?.examples ?? [] });
  }
  return [...active.values()];
}

export function filterPartners(
  list: readonly PartnerResource[],
  type: PartnerType | "",
  query: string,
) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return list.filter(({ fields, examples }) => {
    if (type && fields.type !== type) return false;
    const searchable = [
      fields.name,
      fields.organization,
      fields.aliases,
      fields.scope,
      fields.latestCooperation,
      ...examples.map((e) => e.brand + " " + e.action),
    ]
      .join(" ")
      .toLocaleLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}

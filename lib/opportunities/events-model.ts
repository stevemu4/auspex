export type OpportunityRecord = { id: string; fields: Record<string, string> };
export type CalendarEvent = {
  venueId?: string;
  showDates?: string;
  confirmed?: string;
  performer?: string;
  id: string;
  origin: "public" | "team";
  title: string;
  city: string;
  districts: string;
  kind: string;
  startDate: string;
  endDate: string;
  time: string;
  venue: string;
  route: string;
  audience: string;
  sourceTitle: string;
  sourceUrl: string;
};
export type StorePosition = { lng: number; lat: number; precision: "store" | "building" };
export type LinleeStore = {
  historicalOnly?: boolean;
  sources?: { title: string; url: string }[];
  lastChecked?: string;
  landmarkHint?: string;
  position?: StorePosition;
  coordinateSourceUrl?: string;
  coordinateSourceTitle?: string;
  id: string;
  origin: "public" | "team";
  name: string;
  city: string;
  district: string;
  address: string;
  sourceTitle: string;
  sourceUrl: string;
};
export type CalendarFilter = {
  anchor: string;
  weeks: number;
  city?: string;
  kind?: string;
  query?: string;
};
export type EventGroup = "events" | "stores";

export function shanghaiDate(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const stamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value;
}
export function windowEnd(anchor: string, weeks: number) {
  if (!validDay(anchor) || !Number.isInteger(weeks) || weeks < 1 || weeks > 52) return "";
  const day = new Date(anchor + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + 7 * weeks - 1);
  return day.toISOString().slice(0, 10);
}
export function publicSource(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}
export function cityKey(value: string) {
  const clean = value.trim().replace(/市$/, "");
  return clean === "香港特别行政区" || clean === "香港特別行政區" ? "香港" : clean;
}
function districtKey(value: string) {
  return value.trim().replace(/區/g, "区").replace(/灣/g, "湾").replace(/東/g, "东");
}
const required = {
  events: [
    "title",
    "city",
    "kind",
    "startDate",
    "endDate",
    "venue",
    "audience",
    "sourceTitle",
    "sourceUrl",
  ],
  stores: ["name", "city", "address", "sourceTitle", "sourceUrl"],
};
export function checkOpportunityFields(group: EventGroup, input: Record<string, string>) {
  const clean = Object.fromEntries(
    Object.entries(input).map(([key, value]) => [key, value.trim()]),
  );
  if (group === "events" && !clean.endDate) clean.endDate = clean.startDate;
  if (required[group].some((key) => !clean[key])) throw Error("请填写所有标有 * 的项目。");
  if (
    Object.entries(clean).some(
      ([k, v]) => v.length > (["sourceUrl", "coordinateSourceUrl"].includes(k) ? 2048 : 1500),
    )
  )
    throw Error("文本过长，请缩短后保存。");
  if (!publicSource(clean.sourceUrl)) throw Error("请填写可直接核对的 HTTP 或 HTTPS 来源链接。");
  if (
    group === "events" &&
    (!validDay(clean.startDate) || !validDay(clean.endDate) || clean.endDate < clean.startDate)
  )
    throw Error("请核对开始和结束日期，结束日期须为同日或更晚。");
  if (group === "stores") readStorePosition(clean);
  return clean;
}
export function teamEvents(rows: OpportunityRecord[]): CalendarEvent[] {
  return rows.flatMap(({ id, fields: f }) => {
    try {
      const v = checkOpportunityFields("events", f);
      return [
        {
          id: "team-" + id,
          origin: "team" as const,
          title: v.title,
          venueId: v.venueId,
          showDates: v.showDates,
          confirmed: v.confirmed,
          performer: v.performer,
          city: v.city,
          kind: v.kind,
          districts: v.districts || "",
          time: v.time || "",
          route: v.route || "",
          venue: v.venue,
          audience: v.audience,
          startDate: v.startDate,
          endDate: v.endDate,
          sourceTitle: v.sourceTitle,
          sourceUrl: v.sourceUrl,
        },
      ];
    } catch {
      return [];
    }
  });
}
/** All four fields describe one WGS84 observation. Legacy address-only records are valid. */
export function readStorePosition(
  f: Record<string, string>,
): Pick<LinleeStore, "position" | "coordinateSourceUrl"> {
  if (![f.longitude, f.latitude, f.precision, f.coordinateSourceUrl].some(Boolean)) return {};
  const numeric = /^-?\d{1,3}(?:\.\d{1,12})?$/;
  const lng = Number(f.longitude),
    lat = Number(f.latitude);
  if (
    !numeric.test(f.longitude || "") ||
    !numeric.test(f.latitude || "") ||
    Math.abs(lng) > 180 ||
    Math.abs(lat) > 85 ||
    !["门店", "所在建筑"].includes(f.precision) ||
    !publicSource(f.coordinateSourceUrl)
  )
    throw Error("请同时填写有效的 WGS84 经纬度、定位精度和坐标出处，或将四项留空。");
  return {
    position: { lng, lat, precision: f.precision === "门店" ? "store" : "building" },
    coordinateSourceUrl: f.coordinateSourceUrl,
  };
}
export function teamStores(rows: OpportunityRecord[]): LinleeStore[] {
  return rows.flatMap(({ id, fields: f }) => {
    try {
      const v = checkOpportunityFields("stores", f);
      return [
        {
          id: "team-" + id,
          origin: "team" as const,
          ...readStorePosition(v),
          name: v.name,
          city: v.city,
          district: v.district || "",
          address: v.address,
          sourceTitle: v.sourceTitle,
          sourceUrl: v.sourceUrl,
        },
      ];
    } catch {
      return [];
    }
  });
}
export function upcoming(events: CalendarEvent[], filter: CalendarFilter) {
  const end = windowEnd(filter.anchor, filter.weeks);
  if (!end) return [];
  const query = filter.query?.trim().toLocaleLowerCase("zh-CN") || "";
  return events
    .filter(
      (e) =>
        e.endDate >= filter.anchor &&
        e.startDate <= end &&
        (!filter.city || cityKey(e.city) === cityKey(filter.city)) &&
        (!filter.kind || e.kind === filter.kind) &&
        (!query ||
          [e.title, e.city, e.kind, e.venue, e.route, e.districts, e.audience]
            .join(" ")
            .toLocaleLowerCase("zh-CN")
            .includes(query)),
    )
    .sort(
      (a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title, "zh-CN"),
    );
}
export function localStores(event: CalendarEvent, stores: LinleeStore[]) {
  const districts = new Set(
    event.districts
      .split(/[、,，/；;]/)
      .map(districtKey)
      .filter(Boolean),
  );
  return stores
    .filter((s) => cityKey(s.city) === cityKey(event.city))
    .map((store) => ({
      store,
      sameDistrict: Boolean(store.district && districts.has(districtKey(store.district))),
    }))
    .sort(
      (a, b) =>
        Number(b.sameDistrict) - Number(a.sameDistrict) ||
        a.store.name.localeCompare(b.store.name, "zh-CN"),
    );
}
export function operatingPlan(kind: string) {
  if (/校园|大学|高校/.test(kind))
    return [
      "按该场报名和入校规定，与承办院系确认签到前或离场后的取杯地点和时间。",
      "仅按经承办方确认的团单人数备料，先核实接单门店和校门交接，避免按全校人数推量。",
      "进校配送、校内摆摊、校徽使用及对学生发券，均须经校方确认；先向院系核实可对接的合作形式。",
    ];
  if (/马拉松|路跑|赛事跑/.test(kind))
    return [
      "向门店核实鸣枪前、终点开放后两段营业和取杯时段；结合管制公告确认骑手与顾客可达性。",
      "先查相似周末单量和预订，按实际取杯时段小批次补冰、柠檬和杯材，给高峰分单留人手。",
      "先向组委会核对赛道边设点、选手礼包与赛事标识使用权，向物业确认排队区。",
    ];
  if (/展|博览/.test(kind))
    return [
      "向场馆核实布撤展、开馆、午休和闭馆时刻，询问参展方是否需要分批取杯。",
      "向展商、展务询量，依据已确认的订单分批备水果、杯托和纸袋，约定送达与签收时段。",
      "场内派样、工作证通行及展商团购分别向主办方与物业核对。",
    ];
  if (/音乐|演唱/.test(kind))
    return [
      "按票面核实入场和散场时刻，确认门店是否能覆盖候场与散场取杯。",
      "核查同场馆历史晚间单量，按预订预留人手、杯托和打包位，避免提前大量制作。",
      "场馆外摆、应援图案、艺人肖像及联合宣传须分别取得场馆或权利方确认。",
    ];
  if (/节庆|市集|文旅/.test(kind))
    return [
      "分别核实平日、周末的亮灯或开市时刻，实地记录街区进出口与门店客流方向。",
      "以同街区周末单量作参考，按天气和已订数量滚动补货，先测试一档高峰排班。",
      "地图导览、街区派样或市集摆位的许可范围与时段交由物业和承办方核对。",
    ];
  return [
    "向主办方核实开放和离场时刻，再确定店内值守时段。",
    "核对该店历史同时段单量，先登记预订，再确认物料和排班。",
    "向主办方和物业确认宣传、标识使用或现场设点权限。",
  ];
}

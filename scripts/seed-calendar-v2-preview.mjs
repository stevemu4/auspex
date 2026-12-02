import { FileObjectStore } from "../lib/archive/store.ts";
import { BlobCaseRepository } from "../lib/archive/repository.ts";
const repo = new BlobCaseRepository(new FileObjectStore(".archive-preview"), "local-preview");
for (let b = 0; b < 6; b++) {
  const c = await repo.get(`demo-case-${b * 4}`);
  if (!c) throw Error("Run seed-archive-preview first");
  const date = (n) => `2026-12-${String(n).padStart(2, "0")}`;
  c.campaign = {
    version: 1,
    category: "虚构演示",
    tags: [],
    context: "仅用于日历改版验收，非真实品牌活动。",
    dateNote: "虚构完整日期",
    events: [
      {
        id: "announce",
        kind: "官宣",
        label: "虚构官宣",
        date: date(b + 1),
        status: "recorded",
        note: "演示阶段节点",
        evidenceIds: [],
      },
      {
        id: "launch",
        kind: "上新",
        label: "虚构上新",
        date: date(b + 5),
        end: b === 5 ? "2027-01-15" : date(30 - b),
        status: "recorded",
        note: "演示持续段，期间不重复生成节点",
        evidenceIds: [],
      },
      {
        id: "second",
        kind: "第二波",
        label: "虚构第二阶段",
        date: date(15 + b),
        status: "planned",
        note: "仅预告；不能当作已执行",
        evidenceIds: [],
      },
    ],
  };
  await repo.save(c, c.version, `calendar-v2-demo-${b}`);
}
console.log("Prepared six fictional multi-stage campaigns for December");

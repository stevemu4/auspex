import assert from "node:assert/strict";
import test from "node:test";

import { hasSameResearchIdentity, prepareResearchMerge } from "../app/research-form-merge.ts";

const EVIDENCE_KEYS = ["campaign", "timeline", "product"];

test("clears unchanged evidence when research switches to a new project", () => {
  const previousProject = {
    brand: "林里",
    project: "世界杯黄皮项目",
    campaign: "世界杯旧证据",
    timeline: "2026 年 6 月",
    product: "旧产品",
  };
  const current = {
    ...previousProject,
    project: "永劫无间联名",
    product: "用户为新项目手动补充的产品",
  };

  const result = prepareResearchMerge(current, previousProject, EVIDENCE_KEYS);

  assert.equal(result.replacedProject, true);
  assert.equal(result.next.brand, "林里");
  assert.equal(result.next.project, "永劫无间联名");
  assert.equal(result.next.campaign, "");
  assert.equal(result.next.timeline, "");
  assert.equal(result.next.product, "用户为新项目手动补充的产品");
});

test("keeps the current evidence when researching the same project", () => {
  const current = {
    brand: "林里",
    project: "永劫无间联名",
    campaign: "当前项目证据",
    timeline: "",
    product: "",
  };

  const result = prepareResearchMerge(current, { ...current }, EVIDENCE_KEYS);

  assert.equal(result.replacedProject, false);
  assert.deepEqual(result.next, current);
  assert.equal(hasSameResearchIdentity(result.next, current), true);
});

test("safely rebuilds a legacy draft whose evidence was never bound to an identity", () => {
  const legacyDraft = {
    brand: "林里",
    project: "永劫无间联名",
    campaign: "看球喝林里，世界杯主题活动",
    timeline: "2026 年世界杯期间",
    product: "世界杯项目旧产品",
  };

  const result = prepareResearchMerge(legacyDraft, { ...legacyDraft }, EVIDENCE_KEYS, true);

  assert.equal(result.replacedProject, true);
  assert.equal(result.next.brand, "林里");
  assert.equal(result.next.project, "永劫无间联名");
  assert.equal(result.next.campaign, "");
  assert.equal(result.next.timeline, "");
  assert.equal(result.next.product, "");
});

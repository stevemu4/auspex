import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { opportunityPartners } from "../lib/opportunities/partners-directory.ts";
import {
  blankPartner,
  filterPartners,
  mergePartners,
  partnerError,
  partnerTypes,
  publicWebLink,
} from "../lib/opportunities/partners-model.ts";

const whole = opportunityPartners({ canEdit: false, policy: { selection: "all", caseIds: [] } });
function tableId(localId) {
  return (
    "table-" +
    createHash("sha256")
      .update("auspex-tea-history-2024-2025:" + localId)
      .digest("hex")
      .slice(0, 32)
  );
}

test("目录覆盖四类合作资源，每条都有可核的机构入口、来源及两个待询维度", () => {
  assert.deepEqual(new Set(whole.map((r) => r.fields.type)), new Set(partnerTypes));
  assert.equal(new Set(whole.map((r) => r.id)).size, whole.length);
  for (const { fields, examples } of whole) {
    assert.equal(partnerError(fields), "");
    assert.ok(publicWebLink(fields.contactUrl));
    assert.ok(fields.organization && fields.rightsToConfirm && fields.scheduleToConfirm);
    assert.ok(examples.every((e) => e.brand && e.caseId && publicWebLink(e.url)));
  }
});

test("授权目录只显示可见案卷的案例、机构及来源，未映射的本地编号不授予访问", () => {
  const local = "ML-25-93aa0ade";
  const selected = (ids) =>
    opportunityPartners({ canEdit: false, policy: { selection: "selected", caseIds: ids } });
  assert.deepEqual(opportunityPartners({ canEdit: false, policy: null }), []);
  assert.deepEqual(selected([local]), []);
  const section = selected([tableId(local)]);
  assert.deepEqual(
    new Set(section.map((s) => s.id)),
    new Set(["partner-sanrio", "partner-alifish"]),
  );
  assert.ok(section.every((p) => p.examples.length === 1 && p.examples[0].caseId === local));
  assert.doesNotMatch(JSON.stringify(section), /socialbeta\.com\/campaign\/23273|www\.ctdsb\.net/);
  assert.ok(!section.some((r) => !r.examples.length));
});

test("编辑预置档案保留可见合作证据，新录入资源可按类型、名称、别名与品牌搜索", () => {
  const original = whole.find((r) => r.id === "partner-moomin");
  const revised = {
    ...original.fields,
    name: "修订名称",
    latestCooperation: "某饮品合作",
    cooperationSource: "https://example.org/case",
  };
  const entry = {
    ...blankPartner(),
    name: "新场馆",
    aliases: "会客厅",
    type: "场地",
    sourceTitle: "场馆公示",
    sourceUrl: "https://example.org/",
  };
  const merged = mergePartners(
    [original],
    [
      { id: original.id, fields: revised },
      { id: "local-1", fields: entry },
      { id: "partner-hidden", fields: revised },
    ],
  );
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0].examples, original.examples);
  assert.equal(filterPartners(merged, "场地", "会客厅")[0].id, "local-1");
  assert.equal(filterPartners(merged, "IP", "修订 奈雪")[0].id, original.id);
  assert.deepEqual(filterPartners(merged, "主办方", ""), []);
  const cleared = mergePartners(
    [original],
    [
      {
        id: original.id,
        fields: {
          name: "新名称",
          type: "IP",
          sourceTitle: "新来源",
          sourceUrl: "https://example.org/",
        },
      },
    ],
  );
  assert.equal(cleared[0].fields.contactUrl, "");
});

test("手录记录校验来源网页，填写合作记录必须附可核查的独立链接", () => {
  const fields = {
    ...blankPartner(),
    name: "机构",
    sourceTitle: "公示",
    sourceUrl: "https://example.org",
  };
  for (const url of ["javascript:alert(1)", "file:///private", "https://user:pass@example.org"])
    assert.equal(publicWebLink(url), false);
  assert.ok(partnerError({ ...fields, latestCooperation: "2025 年 4 月的活动" }));
  assert.ok(partnerError({ ...fields, contactUrl: "tel:1234" }));
  assert.equal(
    partnerError({
      ...fields,
      latestCooperation: "2025 年 4 月的活动",
      cooperationSource: "https://example.org/case",
    }),
    "",
  );
});

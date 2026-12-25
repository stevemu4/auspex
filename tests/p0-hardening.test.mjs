import assert from "node:assert/strict";
import test from "node:test";
import { fastModel, planModel } from "../shared/plan-config.ts";
import { hasVerifiedHolidayCalendar, priceWindow } from "../shared/model-pricing.ts";
import { collectionBudgetShare, spendEnabled } from "../shared/spend-budget.ts";
import { ownsPrivateRooms, requirePrivateRoomOwner } from "../lib/archive/private-rooms.ts";
import { Store } from "../companions/xhs-watch/src/store.ts";

test("P0: tiered fastModel defaults to planModel and honors explicit RBB_FAST_MODEL", () => {
  assert.equal(planModel({}), "deepseek-v4-pro");
  assert.equal(fastModel({}), "deepseek-v4-pro");
  assert.equal(
    fastModel({ RBB_MODEL: "deepseek-v4-pro", RBB_FAST_MODEL: "deepseek-flash" }),
    "deepseek-flash",
  );
});

test("P0: spendEnabled defaults on and collectionBudgetShare reserves interactive headroom", () => {
  assert.equal(spendEnabled({}), true);
  assert.equal(spendEnabled({ AUSPEX_SPEND_GATE_ENABLED: "false" }), false);
  assert.equal(collectionBudgetShare({}), 0.75);
  assert.equal(collectionBudgetShare({ AUSPEX_COLLECTION_BUDGET_SHARE: "0.5" }), 0.5);
  assert.equal(collectionBudgetShare({ AUSPEX_COLLECTION_BUDGET_SHARE: "0.01" }), 0.1);
  assert.equal(collectionBudgetShare({ AUSPEX_COLLECTION_BUDGET_SHARE: "2" }), 1);
});

test("P0: future holiday calendar stays unknown unless explicitly verified via env", () => {
  const ts = Date.parse("2028-05-03T10:00:00+08:00");
  assert.equal(hasVerifiedHolidayCalendar(2026, {}), true);
  assert.equal(hasVerifiedHolidayCalendar(2028, {}), false);
  assert.equal(priceWindow(ts, {}), "unknown");
  const env = { AUSPEX_VERIFIED_HOLIDAYS: JSON.stringify({ 2028: [["05-01", "05-05"]] }) };
  assert.equal(hasVerifiedHolidayCalendar(2028, env), true);
  assert.equal(priceWindow(ts, env), "offpeak");
  assert.equal(priceWindow(Date.parse("2028-05-08T10:00:00+08:00"), env), "peak");
});

test("P0: private room allowlist is opt-in UUID-only and preview bypass never activates in production", () => {
  const memberUuid = "11111111-2222-3333-4444-555555555555";
  assert.equal(ownsPrivateRooms({ id: memberUuid }, {}), false);
  assert.equal(
    ownsPrivateRooms({ id: memberUuid }, { AUSPEX_PRIVATE_ROOM_MEMBER_IDS: memberUuid }),
    true,
  );
  assert.equal(
    ownsPrivateRooms({ id: "not-a-uuid" }, { AUSPEX_PRIVATE_ROOM_MEMBER_IDS: "not-a-uuid" }),
    false,
  );
  // Production must never honor preview flags
  assert.equal(
    ownsPrivateRooms(
      { id: "local-preview" },
      { NODE_ENV: "production", AUSPEX_LOCAL_PREVIEW: "1", AUSPEX_PREVIEW_PRIVATE_ROOMS: "1" },
    ),
    false,
  );
  assert.throws(
    () =>
      requirePrivateRoomOwner(
        { id: "local-preview" },
        { NODE_ENV: "production", AUSPEX_LOCAL_PREVIEW: "1", AUSPEX_PREVIEW_PRIVATE_ROOMS: "1" },
      ),
    /PRIVATE_ROOM/,
  );
  // Development with explicit opt-in allows local-preview only
  assert.equal(
    ownsPrivateRooms(
      { id: "local-preview" },
      { NODE_ENV: "development", AUSPEX_LOCAL_PREVIEW: "1", AUSPEX_PREVIEW_PRIVATE_ROOMS: "1" },
    ),
    true,
  );
});

test("P0: XHS store caps permanently failing push retries to prevent infinite error loops", () => {
  const store = new Store(":memory:");
  try {
    store.saveNote({
      noteId: "n-bad",
      account: "heytea",
      brand: "喜茶",
      url: "https://www.xiaohongshu.com/explore/n-bad",
      title: "bad note",
      body: "body",
      tags: [],
      images: [],
      publishedRaw: "",
      publishedAt: null,
      precision: null,
      likes: 10,
      collects: 2,
      comments: 1,
      firstSeenAt: "2026-12-23T00:00:00Z",
      pushedAt: null,
      pushStatus: "pending",
    });
    for (let i = 0; i < 5; i++) {
      assert.equal(store.toPush().length, 1);
      store.setPushResult("n-bad", "failed", null, true);
    }
    assert.equal(store.toPush().length, 0);
    assert.equal(store.quarantinedPushes().length, 1);
  } finally {
    store.close();
  }
});

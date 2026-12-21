import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { configuredAdminEmails, isAdminEmail } from "../app/admin-auth.ts";

test("admin access rejects unknown accounts and accepts normalized configured emails", async () => {
  const previous = process.env.RBB_ADMIN_EMAILS;
  try {
    delete process.env.RBB_ADMIN_EMAILS;
    assert.equal(await isAdminEmail("admin@example.com"), false);
    assert.deepEqual([...configuredAdminEmails()], []);

    process.env.RBB_ADMIN_EMAILS = " Owner@Example.com,second@example.com ";
    assert.equal(await isAdminEmail("owner@example.com"), true);
    assert.equal(await isAdminEmail("SECOND@EXAMPLE.COM"), true);
    assert.equal(await isAdminEmail("other@example.com"), false);
  } finally {
    if (previous === undefined) delete process.env.RBB_ADMIN_EMAILS;
    else process.env.RBB_ADMIN_EMAILS = previous;
  }
});

test("admin page exposes only operational account fields", async () => {
  const [route, dashboard, storage] = await Promise.all([
    readFile(new URL("../app/(legacy)/admin/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/(legacy)/admin/admin-dashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/platform-storage.ts", import.meta.url), "utf8"),
  ]);

  const page = route + dashboard;

  assert.match(route, /if \(!viewer\) redirect\(\"\/\"\)/);
  assert.match(route, /if \(!\(await isAdminEmail\(viewer\.email\)\)\) notFound\(\)/);
  assert.match(page, /getStoredHistory/);
  assert.match(page, /getStoredUsage/);
  assert.match(page, /getStoredStorageUsage/);
  assert.match(page, /getStoredProviderUsage/);
  assert.doesNotMatch(page, /getProviderStatusSnapshot/);
  assert.match(page, /文件内容量/);
  assert.match(page, /磁盘上限未知/);
  assert.doesNotMatch(page, /storagePct|BLOB_CAPACITY_BYTES/);
  const blobAdapter = await readFile(new URL("../shared/company-blob.ts", import.meta.url), "utf8");
  assert.match(blobAdapter, /sum\(octet_length\(body\)\)/i);
  assert.match(page, /模型消耗/);
  const card = await readFile(
    new URL("../app/model-consumption-card.tsx", import.meta.url),
    "utf8",
  );
  assert.match(card, /DeepSeek/);
  assert.doesNotMatch(card, /passwordHash|passwordSalt|tokenHash|RBB_KEY/);
  assert.doesNotMatch(page, /passwordHash|passwordSalt|tokenHash/);
  assert.doesNotMatch(page, /RBB_KEY/);
  assert.match(storage, /prefix: "users\/by-email\/"/);
  assert.match(storage, /consistency: "strong"/);
  assert.match(storage, /store.contentUsage/);
  assert.doesNotMatch(storage, /getMetadata/);
  assert.doesNotMatch(storage, /getWithHeaders/);
});
